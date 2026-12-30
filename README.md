# Ciné-Salon — démarrage Windows

**Important : ne double-clique pas sur `public/index.html`.** Le site doit être lancé par son serveur Node.js.

1. Installe Node.js LTS : https://nodejs.org/
2. Décompresse entièrement `cine-salon-mvp.zip`.
3. Ouvre le dossier `cine-salon`.
4. Double-clique sur `start.bat`.
5. Attends que le terminal affiche « Ciné-Salon prêt sur http://localhost:3000 ».
6. Le navigateur s'ouvre sur http://localhost:3000. Garde la fenêtre noire ouverte.

Si Windows affiche une erreur, ouvre un terminal dans le dossier et exécute `npm install`, puis `npm start`.

## Fonctionnement
Le prototype crée des salons temporaires en mémoire et utilise Socket.IO pour la signalisation WebRTC. Il n'a pas besoin de compte. Pour inviter des amis à distance, le serveur doit être déployé sur un hébergement HTTPS accessible sur Internet; `localhost` ne fonctionne que sur ton ordinateur.

La qualité 4K dépend du navigateur, du débit et du matériel. Pour une diffusion fiable à plusieurs personnes, une infrastructure média SFU/TURN sera nécessaire.
