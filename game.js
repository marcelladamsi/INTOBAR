/*
  Woogles.io-style flash card game
  - Match pairs of words to score points.
  - Time pressure and increasing difficulty each level.
  - Sound effects and high-score storage in localStorage.
*/

const PHRASES = [
  "space",
  "planet",
  "rocket",
  "galaxy",
  "comet",
  "asteroid",
  "nebula",
  "meteor",
  "satellite",
  "orbit",
  "telescope",
  "cosmos",
  "star",
  "gravity",
  "eclipse",
  "astronaut",
  "launch",
  "lunar",
  "solar",
  "horizon",
];

const LEVELS = [
  { level: 1, pairs: 6, time: 30 },
  { level: 2, pairs: 8, time: 35 },
  { level: 3, pairs: 10, time: 40 },
  { level: 4, pairs: 12, time: 45 },
  { level: 5, pairs: 14, time: 50 },
];

const gameAreaEl = document.getElementById("gameArea");
const playerListEl = document.getElementById("playerList");
const currentPlayerEl = document.getElementById("currentPlayer");
const levelEl = document.getElementById("level");
const timerEl = document.getElementById("timer");
const startBtn = document.getElementById("startBtn");
const onlineBtn = document.getElementById("onlineBtn");
const restartBtn = document.getElementById("restartBtn");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayText = document.getElementById("overlayText");
const overlayBtn = document.getElementById("overlayBtn");
const matchSetup = document.getElementById("matchSetup");
const roomCodeInput = document.getElementById("roomCodeInput");
const createRoomBtn = document.getElementById("createRoomBtn");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const refreshLobbyBtn = document.getElementById("refreshLobbyBtn");
const lobbyList = document.getElementById("lobbyList");
const cancelMatchBtn = document.getElementById("cancelMatchBtn");
const readyBtn = document.getElementById("readyBtn");
const readyStatus = document.getElementById("readyStatus");
const readyCountEl = document.getElementById("readyCount");
const readyTotalEl = document.getElementById("readyTotal");
const readyListEl = document.getElementById("readyList");
const soundToggle = document.getElementById("soundToggle");
const onlineStatus = document.getElementById("onlineStatus");
const playerNameInput = document.getElementById("playerNameInput");
const playerCountSelect = document.getElementById("playerCountSelect");
const opponentNameEl = document.getElementById("opponentName");

let numPlayers = 2;
let playerReadyStates = [];
let currentLevelIndex = 0;
let playerNames = Array.from({ length: numPlayers }, (_, i) => `Player ${i + 1}`);
let playerScores = Array(numPlayers).fill(0);
let currentPlayerIndex = 0; // index into playerNames/playerScores
let timerId = null;
let timeRemaining = 0;
let activeCards = [];
let matchedCount = 0;
let isRunning = false;
let highScore = loadHighScore();

// Online multiplayer state
let socket = null;
let matchId = null;
let playerIndex = null;
let isOnline = false;
let isMyTurn = false;
let myName = "Player";
let roomCode = null;

const sounds = createSounds();

startBtn.addEventListener("click", () => startGame(false));
onlineBtn.addEventListener("click", () => showMatchSetup());
createRoomBtn.addEventListener("click", () =>
  startOnlineMatch({ createRoom: true, maxPlayers: Number(playerCountSelect.value) || 2 })
);
joinRoomBtn.addEventListener("click", () => startOnlineMatch({ joinRoom: roomCodeInput.value.trim().toUpperCase() }));
refreshLobbyBtn.addEventListener("click", () => requestLobbyList());
cancelMatchBtn.addEventListener("click", () => cancelMatch());
restartBtn.addEventListener("click", () => restartGame());
overlayBtn.addEventListener("click", () => {
  hideOverlay();
  if (!isRunning) {
    startGame(isOnline);
  } else {
    beginTimer();
  }
});

readyBtn.addEventListener("click", () => {
  if (typeof playerIndex === "number") {
    playerReadyStates[playerIndex] = true;
  }
  updateReadyStatus();
  readyBtn.disabled = true;
  sendOnlineMessage({ type: "ready", playerIndex });
});

soundToggle.addEventListener("change", () => {
  if (!soundToggle.checked) {
    stopAllSounds();
  }
});

window.addEventListener("keydown", (event) => {
  if (!isRunning && event.key === "Enter") {
    startGame();
  }
});

function startGame(online = false) {
  isOnline = online;
  currentLevelIndex = 0;
  numPlayers = Number(playerCountSelect.value) || 2;
  playerNames = Array.from({ length: numPlayers }, (_, i) => `Player ${i + 1}`);
  playerScores = Array(numPlayers).fill(0);
  playerReadyStates = Array(numPlayers).fill(false);
  setCurrentPlayer(0);
  isRunning = !online;
  restartBtn.disabled = false;

  if (online) {
    setReadyElements(false, false);
    showMatchSetup();
  } else {
    updateScore();
    showLevelIntro();
  }
}

function startOnlineMatch(options = {}) {
  myName = playerNameInput.value.trim() || "Player";
  connectSocket(options);
}

let pendingOnlineOptions = null;

function connectSocket(options = {}) {
  pendingOnlineOptions = options;

  if (socket && socket.readyState === WebSocket.OPEN) {
    sendPendingOnlineAction();
    return;
  }

  setOnlineStatus("Connecting…", "");

  const url = "ws://localhost:8080";
  socket = new WebSocket(url);

  socket.addEventListener("open", () => {
    setOnlineStatus("Connected", "online");
    socket.send(JSON.stringify({ type: "join", name: myName }));
    sendPendingOnlineAction();
  });

  socket.addEventListener("message", (event) => {
    try {
      const message = JSON.parse(event.data);
      handleOnlineMessage(message);
    } catch (err) {
      console.warn("Failed to parse message", err);
    }
  });

  socket.addEventListener("close", () => {
    setOnlineStatus("Disconnected", "error");
    isRunning = false;
    isMyTurn = false;
    setOpponentName("—");
    showOverlay();
    overlayTitle.textContent = "Disconnected";
    overlayText.textContent = "Connection lost. Refresh to retry.";
    overlayBtn.style.display = "none";
  });

  socket.addEventListener("error", () => {
    setOnlineStatus("Error", "error");
  });
}

function setOnlineStatus(text, statusClass) {
  onlineStatus.textContent = text;
  onlineStatus.className = `onlineStatus ${statusClass}`.trim();
}

function sendOnlineMessage(msg) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(msg));
}

function sendPendingOnlineAction() {
  if (!pendingOnlineOptions || !socket || socket.readyState !== WebSocket.OPEN) return;

  const { createRoom, joinRoom, listRooms } = pendingOnlineOptions;

  if (createRoom) {
    socket.send(
      JSON.stringify({
        type: "createRoom",
        name: myName,
        maxPlayers: typeof pendingOnlineOptions.maxPlayers === "number" ? pendingOnlineOptions.maxPlayers : 2,
      })
    );
  }

  if (joinRoom) {
    socket.send(JSON.stringify({ type: "joinRoom", name: myName, roomCode: joinRoom }));
  }

  if (listRooms) {
    socket.send(JSON.stringify({ type: "listRooms" }));
  }

  pendingOnlineOptions = null;
}

function handleOnlineMessage(msg) {
  switch (msg.type) {
    case "waiting":
      setOnlineStatus("Waiting for opponent…", "");
      overlayTitle.textContent = "Waiting";
      overlayText.textContent = "Looking for an opponent…";
      overlayBtn.style.display = "none";
      showOverlay();
      break;

    case "roomList":
      renderLobbyList(msg.rooms || []);
      break;

    case "matchCreated":
      roomCode = msg.roomCode;
      setOnlineStatus("Room created", "online");
      overlayTitle.textContent = "Room created";
      overlayText.textContent = `Share code: ${roomCode} to invite players (${msg.maxPlayers || 2} total).`;
      cancelMatchBtn.classList.remove("hidden");
      overlayBtn.style.display = "none";
      readyBtn.style.display = "none";
      showOverlay();
      break;

    case "matchJoined":
      roomCode = msg.roomCode;
      numPlayers = msg.maxPlayers || numPlayers;
      playerNames = Array.isArray(msg.players) ? msg.players : playerNames;
      playerReadyStates = Array(numPlayers).fill(false);
      setOnlineStatus("Joined room", "online");
      overlayTitle.textContent = "Joined room";
      overlayText.textContent = `Waiting for players (${playerNames.length}/${numPlayers}) to be ready.`;
      cancelMatchBtn.classList.remove("hidden");
      overlayBtn.style.display = "none";
      readyBtn.style.display = "inline-flex";
      setReadyElements(true, true);
      updateReadyStatus();
      break;

    case "matchStart":
      matchId = msg.matchId;
      playerIndex = msg.playerIndex;
      playerNames = Array.isArray(msg.playerNames)
        ? msg.playerNames
        : playerNames;
      numPlayers = playerNames.length;
      playerScores = Array(numPlayers).fill(0);
      playerReadyStates = Array(numPlayers).fill(false);

      const others = playerNames
        .map((name, idx) => (idx === playerIndex ? null : name))
        .filter(Boolean);
      setOpponentName(others.join(", ") || "—");

      isMyTurn = playerIndex === 0;
      setCurrentPlayer(playerIndex);
      setOnlineStatus("Matched!", "online");

      setReadyElements(true, true);
      updateReadyStatus();

      overlayTitle.textContent = "Match found!";
      overlayText.textContent = `You are Player ${playerIndex + 1}. Players: ${playerNames.join(", ")}`;
      overlayBtn.style.display = "none";
      readyBtn.style.display = "inline-flex";
      cancelMatchBtn.classList.remove("hidden");
      showOverlay();

      populateBoard(LEVELS[currentLevelIndex], msg.deck);
      break;

    case "flip":
      if (msg.cardId != null) {
        const card = document.querySelector(`.card[data-id=\"${msg.cardId}\"]`);
        if (card && !card.classList.contains("flipped")) {
          flipCard(card);
        }
      }
      break;

    case "state":
      if (Array.isArray(msg.scores)) {
        playerScores = msg.scores;
        updateScore();
      }
      if (typeof msg.currentPlayer === "number") {
        isMyTurn = msg.currentPlayer === playerIndex;
        setCurrentPlayer(msg.currentPlayer);
      }
      break;

    case "readyState":
      if (Array.isArray(msg.readyStates)) {
        playerReadyStates = msg.readyStates;
      }
      if (Array.isArray(msg.playerNames)) {
        playerNames = msg.playerNames;
      }
      updateReadyStatus();

      if (playerReadyStates.every(Boolean)) {
        // All players ready; prepare to start (server confirms via matchReady)
        isMyTurn = playerIndex === 0;
      }
      break;

    case "matchReady":
      // Server confirms all players are ready and match is starting
      playerReadyStates = Array(numPlayers).fill(false);
      isRunning = true;
      isMyTurn = playerIndex === currentPlayerIndex;
      setReadyElements(false);
      hideOverlay();
      beginTimer();
      break;

    case "matchCanceled":
      setOnlineStatus("Match canceled", "error");
      overlayTitle.textContent = "Canceled";
      overlayText.textContent = "Match was canceled. You can create or join another.";
      overlayBtn.textContent = "Play Online";
      overlayBtn.style.display = "inline-flex";
      cancelMatchBtn.classList.add("hidden");
      roomCode = null;
      isOnline = false;
      playerReadyStates = [];
      setOpponentName("—");
      showOverlay();
      break;

    case "error":
      setOnlineStatus("Error", "error");
      overlayTitle.textContent = "Error";
      overlayText.textContent = msg.message || "Something went wrong.";
      overlayBtn.textContent = "Back";
      overlayBtn.style.display = "inline-flex";
      cancelMatchBtn.classList.add("hidden");
      showOverlay();
      break;

    case "matchResult":
      if (typeof msg.currentPlayer === "number") {
        setCurrentPlayer(msg.currentPlayer);
        isMyTurn = msg.currentPlayer === playerIndex;
      }
      break;

    case "endLevel":
      // opponent ended level early
      goToNextLevel();
      break;

    case "opponentDisconnected":
      setOnlineStatus("Opponent disconnected", "error");
      overlayTitle.textContent = "Disconnected";
      overlayText.textContent = "Opponent left the match.";
      overlayBtn.style.display = "none";
      cancelMatchBtn.classList.add("hidden");
      showOverlay();
      break;

    default:
      break;
  }
}

function restartGame() {
  stopTimer();
  currentLevelIndex = 0;
  numPlayers = Number(playerCountSelect.value) || 2;
  playerNames = Array.from({ length: numPlayers }, (_, i) => `Player ${i + 1}`);
  playerScores = Array(numPlayers).fill(0);
  playerReadyStates = Array(numPlayers).fill(false);
  setCurrentPlayer(0);
  isRunning = true;

  if (isOnline) {
    connectSocket();
  } else {
    updateScore();
    showLevelIntro();
  }
}

function showLevelIntro() {
  const level = LEVELS[currentLevelIndex];
  levelEl.textContent = level.level;
  overlayTitle.textContent = `Level ${level.level}`;
  overlayText.textContent = isOnline
    ? `Waiting for opponent…` // updated by server when match starts
    : `Player ${currentPlayerIndex + 1}: match ${level.pairs} pairs in ${level.time} seconds. Get extra points for combos!`;
  overlayBtn.textContent = "Start Level";
  showOverlay();

  if (!isOnline) {
    populateBoard(level);
  }
}

function populateBoard(level, deck = null) {
  const phrases = deck || pickRandom(PHRASES, level.pairs);
  const fullDeck = deck ? deck : shuffle([...phrases, ...phrases]);

  gameAreaEl.innerHTML = "";
  matchedCount = 0;
  activeCards = [];

  fullDeck.forEach((phrase, idx) => {
    const card = createCard(phrase, idx);
    gameAreaEl.appendChild(card);
  });

  adjustGridLayout(level.pairs);
}

function createCard(phrase, id) {
  const card = document.createElement("button");
  card.className = "card";
  card.type = "button";
  card.dataset.phrase = phrase;
  card.dataset.id = id;
  card.setAttribute("aria-label", `Card ${phrase}`);

  const inner = document.createElement("div");
  inner.className = "card__inner";

  const back = document.createElement("div");
  back.className = "card__face card__face--back";

  const front = document.createElement("div");
  front.className = "card__face card__face--front";
  front.textContent = phrase;

  inner.append(back, front);
  card.appendChild(inner);

  card.addEventListener("click", () => handleCardClick(card));
  card.addEventListener("touchstart", () => handleCardClick(card));

  return card;
}

function handleCardClick(card) {
  if (!isRunning) return;
  if (!isMyTurn) return;
  if (card.classList.contains("matched") || card.classList.contains("flipped")) return;
  if (activeCards.length === 2) return;

  flipCard(card);
  playSound("flip");
  activeCards.push(card);

  if (isOnline) {
    sendOnlineMessage({ type: "flip", cardId: card.dataset.id });
  }

  if (activeCards.length === 2) {
    const [first, second] = activeCards;
    const match = first.dataset.phrase === second.dataset.phrase;

    if (match) {
      markMatched(first, second);
      addScoreToCurrentPlayer(100);
      playSound("match");

      if (matchedCount === LEVELS[currentLevelIndex].pairs) {
        playSound("levelUp");
        if (isOnline) {
          sendOnlineMessage({ type: "endLevel", score: playerScores });
        }
        goToNextLevel();
      }
    } else {
      setTimeout(() => {
        flipCard(first);
        flipCard(second);
        activeCards = [];
      }, 750);
      addScoreToCurrentPlayer(-15);
      if (isOnline) {
        sendOnlineMessage({ type: "matchResult", match: false });
      }
      switchPlayer();
      playSound("miss");
    }
  }
}

function markMatched(first, second) {
  first.classList.add("matched");
  second.classList.add("matched");
  matchedCount += 1;
  activeCards = [];
}

function flipCard(card) {
  card.classList.toggle("flipped");
}

function goToNextLevel() {
  stopTimer();
  currentLevelIndex += 1;
  const next = LEVELS[currentLevelIndex];
  if (!next) {
    endGame(true);
    return;
  }
  showLevelIntro();
}

function beginTimer() {
  const level = LEVELS[currentLevelIndex];
  timeRemaining = level.time;
  updateTimerDisplay();

  timerId = setInterval(() => {
    timeRemaining -= 1;
    updateTimerDisplay();

    if (timeRemaining <= 0) {
      stopTimer();
      endGame(false);
    }
  }, 1000);
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
}

function updateTimerDisplay() {
  const minutes = String(Math.floor(timeRemaining / 60)).padStart(2, "0");
  const seconds = String(timeRemaining % 60).padStart(2, "0");
  timerEl.textContent = `${minutes}:${seconds}`;
}

function addScoreToCurrentPlayer(amount) {
  const current = currentPlayerIndex;
  playerScores[current] = Math.max(0, playerScores[current] + amount);
  updateScore();
  if (isOnline) {
    sendOnlineMessage({
      type: "state",
      scores: playerScores,
      currentPlayer: currentPlayerIndex,
    });
  }
}

function switchPlayer() {
  currentPlayerIndex = (currentPlayerIndex + 1) % numPlayers;
  setCurrentPlayer(currentPlayerIndex);

  if (isOnline) {
    isMyTurn = playerIndex === currentPlayerIndex;
    sendOnlineMessage({
      type: "state",
      scores: playerScores,
      currentPlayer: currentPlayerIndex,
    });
  }
}

function updateScore() {
  renderPlayerScores();

  const combined = playerScores.reduce((sum, v) => sum + v, 0);
  if (combined > highScore) {
    highScore = combined;
    saveHighScore(highScore);
  }
}

function renderPlayerScores() {
  playerListEl.innerHTML = playerNames
    .map((name, idx) => {
      const score = playerScores[idx] ?? 0;
      const active = idx === currentPlayerIndex ? "active" : "";
      return `<div class='playerRow ${active}'><span>${name}</span><span>${score}</span></div>`;
    })
    .join("");
}

function setCurrentPlayer(index) {
  currentPlayerIndex = index;
  currentPlayerEl.textContent = playerNames[index] || `Player ${index + 1}`;
  renderPlayerScores();
}

function setOpponentName(name) {
  opponentName = name;
  opponentNameEl.textContent = name;
}

function endGame(won) {
  isRunning = false;
  stopTimer();

  const title = won ? "Level complete!" : "Time's up!";

  const scoreLines = playerNames
    .map((name, idx) => `${name}: ${playerScores[idx] ?? 0}`)
    .join(", ");

  const maxScore = Math.max(...playerScores);
  const winners = playerNames.filter((_, idx) => playerScores[idx] === maxScore);
  const winnerText =
    winners.length === 1 ? `${winners[0]} is leading!` : "It's a tie!";

  const text = won
    ? `Level complete! Scores — ${scoreLines}. ${winnerText}`
    : `Time's up! Final scores — ${scoreLines}.`;

  overlayTitle.textContent = title;
  overlayText.textContent = text;
  overlayBtn.textContent = "Play Again";
  showOverlay();
  playSound(won ? "win" : "lose");

  if (isOnline) {
    sendOnlineMessage({ type: "matchResult", finalScores: playerScores });
  }
}


function showOverlay() {
  overlay.classList.remove("hidden");
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function showMatchSetup() {
  setReadyElements(false, false);
  matchSetup.classList.remove("hidden");
  lobbyList.classList.add("hidden");
  overlayTitle.textContent = "Online Match";
  overlayText.textContent = "Create a room, join by code, or pick an open room from the lobby.";
  overlayBtn.style.display = "none";
  readyBtn.style.display = "none";
  cancelMatchBtn.classList.add("hidden");
  showOverlay();
  requestLobbyList();
}

function hideMatchSetup() {
  matchSetup.classList.add("hidden");
}

function setReadyElements(show, showReadyButton = false) {
  readyStatus.classList.toggle("hidden", !show);
  readyBtn.classList.toggle("hidden", !showReadyButton);
}

function updateReadyStatus() {
  const total = playerNames.length;
  const readyCount = playerReadyStates.filter(Boolean).length;
  readyCountEl.textContent = readyCount;
  readyTotalEl.textContent = total;

  readyListEl.innerHTML = playerNames
    .map((name, idx) => {
      const status = playerReadyStates[idx] ? "Ready" : "Not ready";
      return `<div class='readyRow'><span>${name}</span><span>${status}</span></div>`;
    })
    .join("");
}

function cancelMatch() {
  if (isOnline) {
    sendOnlineMessage({ type: "cancel" });
  }
  setOnlineStatus("Offline", "");
  hideOverlay();
  hideMatchSetup();
  isOnline = false;
  setOpponentName("—");
  roomCode = null;
}

function requestLobbyList() {
  if (!isOnline) {
    connectSocket({ listRooms: true });
    return;
  }

  sendOnlineMessage({ type: "listRooms" });
}

function renderLobbyList(rooms) {
  if (!rooms || rooms.length === 0) {
    lobbyList.innerHTML = "<div class='lobbyItem'>No open rooms.</div>";
    lobbyList.classList.remove("hidden");
    return;
  }

  lobbyList.innerHTML = rooms
    .map((room) => {
      const count = room.currentPlayers || 0;
      const max = room.maxPlayers || 2;
      return `<div class='lobbyItem'><span>${room.creator} (${room.code}) — ${count}/${max} players</span><button data-room='${room.code}'>Join</button></div>`;
    })
    .join("");

  lobbyList.classList.remove("hidden");

  lobbyList.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.room;
      roomCodeInput.value = code;
      startOnlineMatch({ joinRoom: code });
    });
  });
}

function pickRandom(list, count) {
  const copy = [...list];
  const picked = [];
  while (picked.length < count && copy.length) {
    const idx = Math.floor(Math.random() * copy.length);
    picked.push(copy.splice(idx, 1)[0]);
  }
  return picked;
}

function shuffle(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function loadHighScore() {
  const stored = localStorage.getItem("wooglesFlashHighScore");
  return stored ? Number(stored) : 0;
}

function saveHighScore(value) {
  localStorage.setItem("wooglesFlashHighScore", String(value));
}

function createSounds() {
  const audioContext = new (window.AudioContext || window.webkitAudioContext)();
  const sounds = {
    flip: createTone(440, 0.08),
    match: createTone(660, 0.14),
    miss: createTone(220, 0.15),
    levelUp: createTone(880, 0.22),
    win: createTone(1040, 0.3),
    lose: createTone(140, 0.3),
  };

  const activeNodes = new Set();

  return {
    play(name) {
      if (!soundToggle.checked) return;
      const node = sounds[name];
      if (!node) return;
      node();
    },
    stopAll() {
      activeNodes.forEach((osc) => {
        try {
          osc.stop();
        } catch (e) {
          // ignore if already stopped
        }
      });
      activeNodes.clear();
    },
  };

  function createTone(frequency, duration) {
    return () => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.value = 0.14;
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      activeNodes.add(oscillator);
      oscillator.stop(audioContext.currentTime + duration);
      oscillator.onended = () => activeNodes.delete(oscillator);
    };
  }
}

function playSound(name) {
  if (!isRunning && name !== "win" && name !== "lose") return;
  sounds.play(name);
}

function stopAllSounds() {
  sounds.stopAll?.();
}

function adjustGridLayout(pairs) {
  const total = pairs * 2;
  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  gameAreaEl.style.gridTemplateColumns = `repeat(${cols}, minmax(100px, 1fr))`;
  gameAreaEl.style.gridTemplateRows = `repeat(${rows}, auto)`;
}

// Kick off the page UI state
(function init() {
  levelEl.textContent = LEVELS[0].level;
  timerEl.textContent = "00:00";
  setCurrentPlayer(0);
  setOpponentName("—");
  updateScore();
  showOverlay();
})();
