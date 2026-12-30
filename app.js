const socket = io();
let socketReady = false;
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
  msg("homeMessage", "Connexion au serveur perdue. Relance le serveur puis actualise cette page.");
});
socket.on("connect_error", () => {
  socketReady = false;
  $("createBtn").disabled = true;
  $("joinBtn").disabled = true;
  msg("homeMessage", "Le serveur n'est pas démarré. Lance start.bat puis actualise la page.");
});
const $ = id => document.getElementById(id);
let roomCode = null, localStream = null;
const peers = new Map();
const config = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

function showRoom(code) {
  roomCode = code;
  $("home").classList.add("hidden");
  $("room").classList.remove("hidden");
  $("shownCode").textContent = code;
  updateCount();
}
function msg(id, text) { $(id).textContent = text || ""; }
function updateCount() { $("viewerCount").textContent = `${peers.size + 1} personne${peers.size ? "s" : ""}`; }

$("createBtn").onclick = () => {
  if (!socketReady) return msg("homeMessage", "Lance d'abord le serveur avec start.bat.");
  msg("homeMessage", "Création du salon...");

  socket.emit("create-room", null, result => {
    if (!result?.ok) return msg("homeMessage", "Impossible de créer le salon. Réessaie.");
    showRoom(result.code);
  });
};
$("joinBtn").onclick = () => {
  if (!socketReady) return msg("homeMessage", "Lance d'abord le serveur avec start.bat.");
  const code = $("roomCode").value.trim().toUpperCase();
  if (code.length !== 6) return msg("homeMessage", "Entre un code de 6 caractères.");
  socket.emit("join-room", code, result => {
    if (!result?.ok) return msg("homeMessage", result?.error || "Impossible de rejoindre.");
    showRoom(code);
    result.peers.forEach(id => makePeer(id, true));
  });
};
$("roomCode").addEventListener("input", e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
$("copyBtn").onclick = async () => {
  try { await navigator.clipboard.writeText(roomCode); $("copyBtn").textContent = "Copié ✓"; }
  catch { msg("roomMessage", "Copie ce code manuellement : " + roomCode); }
};
function makePeer(id, initiator) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection(config);
  peers.set(id, pc); updateCount();
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  pc.onicecandidate = e => { if (e.candidate) socket.emit("signal", {to:id,data:{candidate:e.candidate}}); };
  pc.ontrack = e => {
    let video = document.getElementById("video-" + id);
    if (!video) {
      $("emptyState").classList.add("hidden");
      video = document.createElement("video");
      video.id = "video-" + id; video.autoplay = true; video.playsInline = true;
      $("videoStage").appendChild(video);
    }
    video.srcObject = e.streams[0];
  };
  pc.onconnectionstatechange = () => {
    if (["failed","closed","disconnected"].includes(pc.connectionState)) removePeer(id);
  };
  if (initiator) pc.createOffer().then(offer => pc.setLocalDescription(offer))
    .then(() => socket.emit("signal", {to:id,data:{description:pc.localDescription}}))
    .catch(() => msg("roomMessage", "Connexion impossible avec un participant."));
  return pc;
}
socket.on("peer-joined", ({id}) => { if (localStream) makePeer(id, true); });
socket.on("signal", async ({from,data}) => {
  const pc = makePeer(from, false);
  try {
    if (data.description) {
      await pc.setRemoteDescription(data.description);
      if (data.description.type === "offer") {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("signal", {to:from,data:{description:pc.localDescription}});
      }
    } else if (data.candidate) await pc.addIceCandidate(data.candidate);
  } catch (err) { console.error(err); msg("roomMessage", "Petit souci de connexion. Réessaie de rejoindre le salon."); }
});
socket.on("peer-left", ({id}) => removePeer(id));
function removePeer(id) {
  const pc = peers.get(id);
  if (pc) { pc.close(); peers.delete(id); }
  document.getElementById("video-" + id)?.remove();
  if (!$("videoStage").querySelector("video")) $("emptyState").classList.remove("hidden");
  updateCount();
}
$("shareBtn").onclick = async () => {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    return msg("roomMessage", "Le partage d'écran n'est pas pris en charge ici. Essaie Chrome ou Edge sur ordinateur, en HTTPS.");
  }
  try {
    localStream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30, max: 60 } },
      audio: true
    });
    $("emptyState").classList.add("hidden");
    let preview = document.getElementById("localPreview");
    if (!preview) {
      preview = document.createElement("video"); preview.id = "localPreview";
      preview.autoplay = true; preview.muted = true; preview.playsInline = true;
      $("videoStage").appendChild(preview);
    }
    preview.srcObject = localStream;
    peers.forEach(pc => localStream.getTracks().forEach(track => pc.addTrack(track, localStream)));
    $("shareBtn").disabled = true; $("stopBtn").disabled = false;
    localStream.getVideoTracks()[0].onended = stopShare;
    msg("roomMessage", "Ton écran est partagé. La qualité réelle dépend de ta connexion et de celle des participants.");
  } catch (err) {
    if (err.name !== "NotAllowedError") msg("roomMessage", "Le partage n'a pas pu démarrer. Vérifie les autorisations du navigateur.");
  }
};
function stopShare() {
  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }
  document.getElementById("localPreview")?.remove();
  peers.forEach(pc => {
    pc.getSenders().filter(s => s.track).forEach(s => { pc.removeTrack(s); });
  });
  $("shareBtn").disabled = false; $("stopBtn").disabled = true;
  if (!$("videoStage").querySelector("video")) $("emptyState").classList.remove("hidden");
}
$("stopBtn").onclick = stopShare;
$("leaveBtn").onclick = () => {
  stopShare();
  peers.forEach((pc,id) => removePeer(id));
  socket.emit("close-room");
  roomCode = null;
  $("room").classList.add("hidden"); $("home").classList.remove("hidden");
  $("roomCode").value = ""; msg("roomMessage", "");
};
window.addEventListener("beforeunload", () => socket.emit("close-room"));