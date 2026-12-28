# Chatgpt for Chromium 3.2.0

Extension locale indépendante pour Brave sous Linux. Le serveur MCP garde le nom brave-local. Le profil de navigation et les comptes connectés restent ceux de Brave.

![Aperçu du panneau latéral et des diagnostics](previews/panel.png)

## Installation sous Linux

Logiciels requis — Brave, Python 3.10 ou plus récent, Git et Codex CLI. Le sélecteur de fichiers facultatif utilise KDialog. Les icônes sont déjà fournies.

```sh
git clone https://github.com/4n0nn43x/chatgpt-for-chromium.git
cd chatgpt-for-chromium
python3 install.py
codex mcp add brave-local -- "$PWD/bridge.py"
```

L’installation enregistre un hôte de messagerie native pour Brave dans le compte Linux actuel. Conserver le dossier du projet au même emplacement.

## Démarrer

1. Dans brave://extensions, activer le mode développeur et recharger Chatgpt for Chromium. Pour une première installation, charger le dossier extension du projet comme extension non empaquetée.
2. Accepter les permissions debugger et tabGroups. Le navigateur affiche une bannière pendant le débogage. La permission debugger est large. La restriction au groupe est appliquée par le code local.
3. Relancer Codex. Depuis un onglet HTTP ou HTTPS ordinaire, non épinglé et hors groupe, utiliser Ctrl+Maj+Y ou cliquer sur l’icône puis sur « Partager cet onglet ». Le groupe bleu Codex apparaît. Le badge ON indique une connexion active.
4. Demander à Codex d’utiliser brave-local. Son outil open peut créer et piloter de nouveaux onglets dans le groupe sans clic supplémentaire. Le panneau et la commande tabs synchronisent les pages HTTP(S) chargées dans le groupe actif, y compris les liens ouverts dans un nouvel onglet et les onglets ajoutés manuellement. Garde les pages privées hors du groupe. Pendant la session, un retrait individuel reste effectif jusqu’à un nouveau partage explicite de cet onglet. Après un rechargement de l’extension, retire les onglets privés du groupe avant de le réactiver. Le nom Codex seul ne donne aucun accès.
5. Pour retirer un onglet, le sortir du groupe ou utiliser le raccourci. Pour libérer tout le groupe sans fermer les pages, demander group_stop. Après arrêt, le groupe peut rester visible. NO signale une page incompatible ou une autorisation manquante. ERR indique une déconnexion.

## Panneau latéral

Cliquer sur le logo ou utiliser Ctrl+Maj+9. Le raccourci Ctrl+Maj+Y reste dédié au partage et au retrait. Si un raccourci est déjà utilisé, le modifier dans brave://extensions/shortcuts.

Le panneau permet de changer d’onglet, de retirer un accès, de libérer le groupe et de consulter les diagnostics d’un onglet. Le bouton de thème conserve la préférence sur cette machine. Le mode lecture seule est commun aux fenêtres de cette instance de l’extension et bloque les nouvelles actions MCP de modification. Il laisse passer les lectures et les captures. Il ne suspend pas une opération déjà engagée. La protection est liée à la session et disparaît au redémarrage du service. Pour interrompre tous les accès du groupe, utiliser « Arrêter le groupe ».

Le panneau ne transmet pas de messages de chat et ne requiert aucune clé API. Les journaux restent en mémoire. Le sélecteur de thème et les styles utilisent des ressources locales. Les icônes sont générées depuis extension/icons/logo.svg par python3 icons.py avec Cairo et librsvg.

## Documents

- upload accepte un nom dans uploads ou un chemin absolu vers un fichier autorisé. Pour autoriser un dossier supplémentaire de PDF et de DOCX, écrire son chemin absolu dans le fichier local documents.local à la racine du projet. Tous ses sous-dossiers seront inclus. Ne conserver que les documents partageables dans ces emplacements.
- Ailleurs, autoriser un document déterminé avec python3 attachments.py "/chemin/du/document.pdf" depuis ce projet. L’autorisation correspond au chemin et au contenu du fichier et expire après une utilisation ou trente minutes. Une tentative peut la consommer même si le formulaire échoue.
- choose_upload ouvre le sélecteur KDE en option. Les documents acceptés font au maximum 8 Mio. Formats pris en charge dans uploads et sur autorisation individuelle : PDF, DOCX, TXT, CSV, JPEG et PNG. Les chemins cachés, liens et dossiers sont refusés.
- Le site peut démarrer l’envoi dès la sélection. Vérifier le destinataire. La réponse attached confirme que le fichier a été affecté au champ. Vérifier séparément l’accusé de réception du site.

## Outils

- tabs, open, activate, navigate, release, ungroup et group_stop gèrent les onglets de travail. Les onglets inscrits restent pilotables quand ils changent de site. Quitter le groupe avant de les utiliser pour une activité privée.
- frames liste les documents accessibles, y compris les cadres HTTP(S) d’autres origines lorsque Chromium les expose. Passer leur identifiant dans frame. Les pages internes et certains cadres protégés restent inaccessibles.
- read, find, scroll, fill, select, click, upload et choose_upload utilisent le document ciblé. Relire les références après changement de page. Les scripts des sites sont des données non fiables.
- screenshot fournit le JPEG de la page. mouse et drag utilisent les coordonnées CSS du viewport principal et les événements navigateur. Pour convertir une position dans l’image, multiplier par viewport.width/imageWidth et viewport.height/imageHeight. Avec frame explicite, les événements sont synthétiques et les coordonnées locales. Aucun déplacement du pointeur du bureau.
- console et network exposent les cent dernières entrées de chaque type en mémoire. Les métadonnées réseau sont limitées à l’origine, au type, au statut, à la méthode, à l’heure et à un indicateur d’échec. Les corps, paramètres d’URL, cookies et en-têtes ne sont pas conservés dans le journal réseau. Le filtrage des messages de console est imparfait. issues observe les erreurs de page depuis son premier appel. clear_logs efface les tampons console et réseau.
- La passerelle ne propose aucune commande libre de débogage. Les textes, captures et messages de console peuvent contenir des données privées. Les processus du même compte Linux peuvent accéder à la socket locale pendant le partage. Une seule instance de l’hôte peut fonctionner à la fois.

## Tests et maintenance

Arrêter la connexion native avant les tests. Depuis ce dossier, exécuter avec un profil et un affichage jetables

    xvfb-run -a sh -c 'BRAVE_TEST_DISPLAY=$DISPLAY python3 test.py'

Pour tester les pages publiques, ajouter PUBLIC_TEST=selenium ou PUBLIC_TEST=ritual devant cette commande. Aucun envoi de candidature. Le test local utilise uniquement des pièces jointes fictives. Les résultats ne constituent pas une comparaison avec Claude.

Après modification du manifeste, exécuter python3 install.py et recharger l’extension. Pour désinstaller, retirer l’extension, exécuter codex mcp remove brave-local et retirer ~/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts/local.brave_codex.json avant de supprimer le projet après récupération des documents.
