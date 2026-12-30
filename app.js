
const socket = io();

const $ = id => document.getElementById(id);

let socketReady = false;
let roomCode = null;
let localStream = null;

const peers = new Map();

const config = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

// -----------------------------
// CONNEXION AU SERVEUR
// -----------------------------

socket.on("connect", () => {
  socketReady = true;

  $("createBtn").disabled = false;
  $("joinBtn").disabled = false;

  msg("homeMessage", "");
});

socket.on("disconnect", () => {
  socketReady = false;

  $("createBtn").disabled = true;
  $("joinBtn").disabled = true;

  msg("homeMessage", "Connexion au serveur perdue. Actualise la page.");
});

socket.on("connect_error", err => {
  console.error(err);
  msg("homeMessage", "Impossible de contacter le serveur.");
});

function msg(id, text) {
  const element = $(id);
  if (element) element.textContent = text || "";
}

function updateCount() {
  $("viewerCount").textContent =
    `${peers.size + 1} personne${peers.size ? "s" : ""}`;
}

// -----------------------------
// AFFICHAGE DU SALON
// -----------------------------

function showRoom(code) {
  roomCode = code;

  $("home").classList.add("hidden");
  $("room").classList.remove("hidden");

  $("shownCode").textContent = code;

  updateCount();
}

// -----------------------------
// CREATION DU SALON
// -----------------------------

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

// -----------------------------
// REJOINDRE UN SALON
// -----------------------------

$("joinBtn").onclick = () => {
  if (!socketReady) return;

  const code = $("roomCode").value.trim().toUpperCase();

  if (code.length !== 6) {
    return msg("homeMessage", "Entre un code de 6 caractères.");
  }

  socket.emit("join-room", code, result => {
    if (!result?.ok) {
      return msg("homeMessage", result?.error || "Impossible de rejoindre.");
    }

    showRoom(code);

    // Le nouvel arrivant initie les connexions.
    result.peers.forEach(id => makePeer(id, true));
  });
};

// -----------------------------
// COPIER LE CODE
// -----------------------------

$("roomCode").addEventListener("input", e => {
  e.target.value = e.target.value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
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
// CREATION DES CONNEXIONS WEBRTC
// -----------------------------

function makePeer(id, initiator) {
  if (peers.has(id)) return peers.get(id);

  const pc = new RTCPeerConnection(config);

  const state = {
    pc,
    makingOffer: false,
    ignoreOffer: false,
    pendingCandidates: [],
    videoSender: null,
    audioSender: null
  };

  peers.set(id, state);

  // Préparer les pistes dès le début.
  const videoTransceiver = pc.addTransceiver("video", {
    direction: "sendrecv"
  });

  const audioTransceiver = pc.addTransceiver("audio", {
    direction: "sendrecv"
  });

  state.videoSender = videoTransceiver.sender;
  state.audioSender = audioTransceiver.sender;

  updateCount();

  // Recevoir les flux vidéo et audio.
  pc.ontrack = event => {
    let video = document.getElementById("video-" + id);

    if (!video) {
      $("emptyState").classList.add("hidden");

      video = document.createElement("video");
      video.id = "video-" + id;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");

      $("videoStage").appendChild(video);
    }

    if (event.streams && event.streams[0]) {
      video.srcObject = event.streams[0];
    } else {
      let stream = video.srcObject;

      if (!stream) {
        stream = new MediaStream();
        video.srcObject = stream;
      }

      if (!stream.getTracks().some(t => t.id === event.track.id)) {
        stream.addTrack(event.track);
      }
    }

    video.play().catch(err => {
      console.warn("Lecture vidéo en attente :", err);
    });
  };

  // Envoyer les candidats ICE.
  pc.onicecandidate = event => {
    if (event.candidate) {
      socket.emit("signal", {
        to: id,
        data: { candidate: event.candidate }
      });
    }
  };

  // Surveillance de la connexion.
  pc.onconnectionstatechange = () => {
    console.log("Connexion avec", id, ":", pc.connectionState);

    if (pc.connectionState === "failed") {
      msg("roomMessage", "Connexion impossible avec un participant. Vérifie le réseau.");
      removePeer(id);
    }

    if (pc.connectionState === "closed") {
      removePeer(id);
    }
  };

  // Le nouvel arrivant crée une offre.
  if (initiator) {
    createOffer(id, state);
  }

  // Si un partage est déjà en cours, l'envoyer au nouvel arrivant.
  if (localStream) {
    attachStream(state);
  }

  return state;
}

// -----------------------------
// CREER UNE OFFRE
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

  } catch (err) {
    console.error("Erreur création offre :", err);
  } finally {
    state.makingOffer = false;
  }
}

// -----------------------------
// AJOUTER LE PARTAGE AUX PARTICIPANTS
// -----------------------------

async function attachStream(state) {
  if (!localStream) return;

  const videoTrack = localStream.getVideoTracks()[0] || null;
  const audioTrack = localStream.getAudioTracks()[0] || null;

  try {
    await state.videoSender.replaceTrack(videoTrack);
    await state.audioSender.replaceTrack(audioTrack);
  } catch (err) {
    console.error("Erreur envoi du partage :", err);
  }
}

// -----------------------------
// NOUVEAU PARTICIPANT
// -----------------------------

socket.on("peer-joined", ({ id }) => {
  // Le participant déjà présent attend l'offre du nouvel arrivant.
  makePeer(id, false);
});

// -----------------------------
// RECEPTION DES SIGNAUX WEBRTC
// -----------------------------

socket.on("signal", async ({ from, data }) => {
  const state = makePeer(from, false);
  const pc = state.pc;

  try {
    if (data.description) {
      const description = data.description;

      const offerCollision =
        description.type === "offer" &&
        (state.makingOffer || pc.signalingState !== "stable");

      state.ignoreOffer = !false && offerCollision;

      if (state.ignoreOffer) {
        console.warn("Offre concurrente ignorée :", from);
        return;
      }

      await pc.setRemoteDescription(description);

      // Ajouter les candidats reçus avant la description distante.
      while (state.pendingCandidates.length) {
        const candidate = state.pendingCandidates.shift();

        await pc.addIceCandidate(candidate);
      }

      if (description.type === "offer") {
        // Si un partage est en cours, ses pistes sont déjà préparées.
        await attachStream(state);

        const answer = await pc.createAnswer();

        await pc.setLocalDescription(answer);

        socket.emit("signal", {
          to: from,
          data: {
            description: pc.localDescription
          }
        });
      }

    } else if (data.candidate) {

      if (pc.remoteDescription) {
        await pc.addIceCandidate(data.candidate);
      } else {
        state.pendingCandidates.push(data.candidate);
      }
    }

  } catch (err) {
    console.error("Erreur de signalisation :", err);

    msg(
      "roomMessage",
      "Problème de connexion avec un participant. Réessaie."
    );
  }
});

// -----------------------------
// DEPART D'UN PARTICIPANT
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

  document.getElementById("video-" + id)?.remove();

  if (!$("videoStage").querySelector("video")) {
    $("emptyState").classList.remove("hidden");
  }

  updateCount();
}

// -----------------------------
// DEMARRER LE PARTAGE D'ECRAN
// -----------------------------

$("shareBtn").onclick = async () => {

  if (!navigator.mediaDevices?.getDisplayMedia) {
    return msg(
      "roomMessage",
      "Le partage nécessite Chrome ou Edge sur une connexion HTTPS."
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

    // Affichage local.
    $("emptyState").classList.add("hidden");

    let preview = document.getElementById("localPreview");

    if (!preview) {
      preview = document.createElement("video");

      preview.id = "localPreview";
      preview.autoplay = true;
      preview.muted = true;
      preview.playsInline = true;
      preview.setAttribute("playsinline", "");

      $("videoStage").appendChild(preview);
    }

    preview.srcObject = localStream;

    await preview.play().catch(() => {});

    // Envoyer les pistes à tous les participants.
    const tasks = [];

    for (const state of peers.values()) {
      tasks.push(attachStream(state));
    }

    await Promise.all(tasks);

    $("shareBtn").disabled = true;
    $("stopBtn").disabled = false;

    const videoTrack = localStream.getVideoTracks()[0];

    if (videoTrack) {
      videoTrack.onended = () => stopShare();
    }

    msg(
      "roomMessage",
      "Partage démarré ! Les participants peuvent maintenant voir ton écran."
    );

  } catch (err) {
    console.error("Erreur partage :", err);

    localStream = null;

    if (err.name !== "NotAllowedError") {
      msg(
        "roomMessage",
        "Impossible de démarrer le partage. Vérifie les autorisations du navigateur."
      );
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

  // Retirer les pistes sans fermer les connexions.
  const tasks = [];

  for (const state of peers.values()) {
    tasks.push(
      state.videoSender.replaceTrack(null),
      state.audioSender.replaceTrack(null)
    );
  }

  await Promise.allSettled(tasks);

  stream.getTracks().forEach(track => {
    track.stop();
  });

  document.getElementById("localPreview")?.remove();

  $("shareBtn").disabled = false;
  $("stopBtn").disabled = true;

  msg("roomMessage", "Tu as arrêté le partage d'écran.");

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
// FERMETURE DE LA PAGE
// -----------------------------

window.addEventListener("beforeunload", () => {
  socket.emit("close-room");
});
