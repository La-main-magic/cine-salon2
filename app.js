
const socket = io();

const $ = id => document.getElementById(id);

let socketReady = false;
let roomCode = null;
let localStream = null;

const peers = new Map();

const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

// -----------------------------
// MESSAGES
// -----------------------------

function msg(id, text) {
  const el = $(id);
  if (el) el.textContent = text || "";
}

function updateCount() {
  if ($("viewerCount")) {
    $("viewerCount").textContent =
      `${peers.size + 1} personne${peers.size ? "s" : ""}`;
  }
}

// -----------------------------
// SOCKET.IO
// -----------------------------

socket.on("connect", () => {
  socketReady = true;

  $("createBtn").disabled = false;
  $("joinBtn").disabled = false;

  msg("homeMessage", "");

  console.log("Connecté au serveur :", socket.id);
});

socket.on("disconnect", () => {
  socketReady = false;

  $("createBtn").disabled = true;
  $("joinBtn").disabled = true;

  msg("homeMessage", "Connexion au serveur perdue.");
});

socket.on("connect_error", error => {
  console.error(error);
  msg("homeMessage", "Impossible de contacter le serveur.");
});

// -----------------------------
// SALONS
// -----------------------------

function showRoom(code) {
  roomCode = code;

  $("home").classList.add("hidden");
  $("room").classList.remove("hidden");

  $("shownCode").textContent = code;

  updateCount();
}

$("createBtn").onclick = () => {
  if (!socketReady) return;

  msg("homeMessage", "Création du salon...");

  socket.emit("create-room", null, result => {
    if (!result?.ok) {
      return msg("homeMessage", "Impossible de créer le salon.");
    }

    showRoom(result.code);
  });
};

$("joinBtn").onclick = () => {
  if (!socketReady) return;

  const code = $("roomCode").value.trim().toUpperCase();

  if (code.length !== 6) {
    return msg("homeMessage", "Entre un code de 6 caractères.");
  }

  socket.emit("join-room", code, result => {
    if (!result?.ok) {
      return msg("homeMessage", result?.error);
    }

    showRoom(code);

    result.peers.forEach(id => createPeer(id, true));
  });
};

$("roomCode").addEventListener("input", e => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
});

$("copyBtn").onclick = async () => {
  try {
    await navigator.clipboard.writeText(roomCode);
    $("copyBtn").textContent = "Copié ✓";
  } catch {
    msg("roomMessage", "Code du salon : " + roomCode);
  }
};

// -----------------------------
// CREATION WEBRTC
// -----------------------------

function createPeer(id, initiator) {
  if (peers.has(id)) return peers.get(id);

  const pc = new RTCPeerConnection(rtcConfig);

  const state = {
    pc,
    videoSender: null,
    audioSender: null,
    pendingCandidates: [],
    makingOffer: false
  };

  peers.set(id, state);

  // Préparer les pistes vidéo et audio.
  const video = pc.addTransceiver("video", {
    direction: "sendrecv"
  });

  const audio = pc.addTransceiver("audio", {
    direction: "sendrecv"
  });

  state.videoSender = video.sender;
  state.audioSender = audio.sender;

  updateCount();

  // Réception des vidéos.
  pc.ontrack = async event => {
    console.log("Piste reçue :", event.track.kind);

    let element = $("video-" + id);

    if (!element) {
      $("emptyState").classList.add("hidden");

      element = document.createElement("video");

      element.id = "video-" + id;
      element.autoplay = true;
      element.playsInline = true;
      element.muted = true;
      element.controls = true;

      element.style.width = "100%";
      element.style.height = "100%";
      element.style.objectFit = "contain";
      element.style.background = "#000";

      $("videoStage").appendChild(element);
    }

    if (event.streams && event.streams[0]) {
      element.srcObject = event.streams[0];
    } else {
      if (!element.srcObject) {
        element.srcObject = new MediaStream();
      }

      const exists = element.srcObject
        .getTracks()
        .some(track => track.id === event.track.id);

      if (!exists) {
        element.srcObject.addTrack(event.track);
      }
    }

    try {
      await element.play();
      console.log("Lecture distante démarrée !");
    } catch (error) {
      console.warn("Lecture automatique bloquée :", error);
    }
  };

  // Candidats ICE.
  pc.onicecandidate = event => {
    if (event.candidate) {
      socket.emit("signal", {
        to: id,
        data: { candidate: event.candidate }
      });
    }
  };

  pc.oniceconnectionstatechange = () => {
    console.log(id, "ICE :", pc.iceConnectionState);

    if (pc.iceConnectionState === "failed") {
      msg("roomMessage", "Connexion vidéo impossible. Vérifie le réseau.");
    }
  };

  pc.onconnectionstatechange = () => {
    console.log(id, "WebRTC :", pc.connectionState);

    if (pc.connectionState === "failed") {
      msg("roomMessage", "La connexion vidéo a échoué.");
    }
  };

  // Si un partage est déjà actif.
  if (localStream) {
    attachStream(state);
  }

  // Un seul participant crée l'offre.
  if (initiator) {
    createOffer(id, state);
  }

  return state;
}

// -----------------------------
// OFFRE WEBRTC
// -----------------------------

async function createOffer(id, state) {
  const pc = state.pc;

  try {
    state.makingOffer = true;

    const offer = await pc.createOffer();

    await pc.setLocalDescription(offer);

    socket.emit("signal", {
      to: id,
      data: {
        description: pc.localDescription
      }
    });

  } catch (error) {
    console.error("Erreur offre :", error);
  } finally {
    state.makingOffer = false;
  }
}

// -----------------------------
// PARTAGE AUX PARTICIPANTS
// -----------------------------

async function attachStream(state) {
  if (!localStream) return;

  const videoTrack = localStream.getVideoTracks()[0] || null;
  const audioTrack = localStream.getAudioTracks()[0] || null;

  try {
    await state.videoSender.replaceTrack(videoTrack);
    await state.audioSender.replaceTrack(audioTrack);
  } catch (error) {
    console.error("Erreur envoi du flux :", error);
  }
}

// -----------------------------
// NOUVEAU PARTICIPANT
// -----------------------------

socket.on("peer-joined", ({ id }) => {
  createPeer(id, false);
});

// -----------------------------
// SIGNALISATION
// -----------------------------

socket.on("signal", async ({ from, data }) => {
  const state = createPeer(from, false);
  const pc = state.pc;

  try {
    if (data.description) {
      const description = data.description;

      if (description.type === "offer") {
        if (state.makingOffer || pc.signalingState !== "stable") {
          console.warn("Offre concurrente ignorée.");
          return;
        }

        await pc.setRemoteDescription(description);

        while (state.pendingCandidates.length) {
          await pc.addIceCandidate(
            state.pendingCandidates.shift()
          );
        }

        await attachStream(state);

        const answer = await pc.createAnswer();

        await pc.setLocalDescription(answer);

        socket.emit("signal", {
          to: from,
          data: {
            description: pc.localDescription
          }
        });

      } else if (description.type === "answer") {
        await pc.setRemoteDescription(description);

        while (state.pendingCandidates.length) {
          await pc.addIceCandidate(
            state.pendingCandidates.shift()
          );
        }
      }

    } else if (data.candidate) {

      if (pc.remoteDescription) {
        await pc.addIceCandidate(data.candidate);
      } else {
        state.pendingCandidates.push(data.candidate);
      }
    }

  } catch (error) {
    console.error("Erreur signalisation :", error);
    msg("roomMessage", "Erreur de connexion vidéo.");
  }
});

// -----------------------------
// DEPART PARTICIPANT
// -----------------------------

socket.on("peer-left", ({ id }) => {
  removePeer(id);
});

function removePeer(id) {
  const state = peers.get(id);

  if (state) {
    state.pc.close();
    peers.delete(id);
  }

  $("video-" + id)?.remove();

  if (!$("videoStage").querySelector("video")) {
    $("emptyState").classList.remove("hidden");
  }

  updateCount();
}

// -----------------------------
// DEMARRER LE PARTAGE
// -----------------------------

$("shareBtn").onclick = async () => {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    return msg(
      "roomMessage",
      "Le partage nécessite Chrome ou Edge en HTTPS."
    );
  }

  try {
    localStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 }
      },
      audio: true
    });

    $("emptyState").classList.add("hidden");

    let preview = $("localPreview");

    if (!preview) {
      preview = document.createElement("video");

      preview.id = "localPreview";
      preview.autoplay = true;
      preview.muted = true;
      preview.playsInline = true;

      preview.style.width = "100%";
      preview.style.height = "100%";
      preview.style.objectFit = "contain";

      $("videoStage").appendChild(preview);
    }

    preview.srcObject = localStream;

    await preview.play().catch(() => {});

    // Envoyer le flux à tous les participants.
    await Promise.all(
      [...peers.values()].map(state => attachStream(state))
    );

    $("shareBtn").disabled = true;
    $("stopBtn").disabled = false;

    const videoTrack = localStream.getVideoTracks()[0];

    videoTrack.onended = stopShare;

    msg("roomMessage", "Partage d'écran démarré !");

  } catch (error) {
    console.error("Erreur partage :", error);

    localStream = null;

    if (error.name !== "NotAllowedError") {
      msg("roomMessage", "Impossible de démarrer le partage.");
    }
  }
};

// -----------------------------
// ARRETER LE PARTAGE
// -----------------------------

async function stopShare() {
  if (!localStream) return;

  const stream = localStream;

  localStream = null;

  await Promise.allSettled(
    [...peers.values()].flatMap(state => [
      state.videoSender.replaceTrack(null),
      state.audioSender.replaceTrack(null)
    ])
  );

  stream.getTracks().forEach(track => track.stop());

  $("localPreview")?.remove();

  $("shareBtn").disabled = false;
  $("stopBtn").disabled = true;

  msg("roomMessage", "Partage arrêté.");

  if (!$("videoStage").querySelector("video")) {
    $("emptyState").classList.remove("hidden");
  }
}

$("stopBtn").onclick = stopShare;

// -----------------------------
// QUITTER LE SALON
// -----------------------------

$("leaveBtn").onclick = async () => {
  await stopShare();

  for (const id of [...peers.keys()]) {
    removePeer(id);
  }

  socket.emit("close-room");

  roomCode = null;

  $("room").classList.add("hidden");
  $("home").classList.remove("hidden");

  $("roomCode").value = "";

  msg("roomMessage", "");
};

// -----------------------------
// FERMETURE
// -----------------------------

window.addEventListener("beforeunload", () => {
  socket.emit("close-room");
});
