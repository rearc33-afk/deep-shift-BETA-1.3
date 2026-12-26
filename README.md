# Deep Shift

## Easiest way to start (do not open index.html directly)
1. Install Node.js from nodejs.org (LTS version).
2. Unzip the whole folder.
3. Windows: double-click `Start Game Windows.bat`. Mac: double-click `Start Game Mac.command`
   (if the Mac blocks it, allow it in System Settings > Privacy & Security).
4. The first start downloads what it needs, then the game opens in your browser. Keep the black window open.

A phone or tablet cannot run the game folder. Use a computer.

## Play on your own computer
1. Install Node.js (nodejs.org, the LTS version).
2. Unzip, open a terminal in the `deepshift` folder, then run `npm install` and `npm start`.
3. Open http://localhost:3000 in Chrome or Edge. Two tabs or windows are enough to try a lobby.

## Play with friends
Browsers only allow the microphone on localhost or a secure (https) address, so put the game online.
On a Node host such as Render: upload this folder to a GitHub repository, create a "Web Service" from it,
build command `npm install`, start command `npm start`. Send your friends the https link.

## Secrets (spoilers, don't share with players)
- The Mimic looks exactly like a miner and is sent to players as one. It picks someone more than 30 m
  from its victim and replays that person's real voice clips, starting with their mic check line.
  It does not invent new sentences.
- It attacks a victim it has followed for a while when nobody else is close.
- The Follower appears after 30 s, the Mimic after 75 s, spiders at 0, 45, 90 and 135 s.

## Tuning
All timings, sizes and prices are at the top of `server.js` (CFG, ORES, SHOP).

## Good to know
- Keyboard and mouse only. Set in 1851: flintlock pistol, musket, black powder kegs (dynamite came later).
- Captions use the browser's speech recognition (Chrome and Edge). In Chrome this sends mic audio to
  Google for transcription; remove the recognition block in `public/audio.js` if you don't want that.
  The voice players hear is masked on their own computer.
- Tell your players their voice clips may be replayed (the join screen already says so).


## Latest gameplay tuning
- Shifts last 5 minutes.
- Crew quota is reduced by 20% (base $96 per player).
- Players start each day with 5 dynamite kegs; extra kegs cost $10.
- Voice chat uses a clearer radio-style filter that preserves the original speech signal.


## Multiplayer economy and combat rules
- Ore sales add money to the individual player's wallet.
- Players can spend their own wallet in the company store or deposit it at the hoist toward the shared crew quota.
- Pickaxes, guns, and powder blasts cannot damage other players.
- The Mimic is untargetable while disguised and becomes a valid monster target once revealed.
