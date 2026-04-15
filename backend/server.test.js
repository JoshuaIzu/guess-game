/**
 * server.test.js
 *
 * Integration tests for socketHandler.js
 *
 * Comprehensive test suite covering all socket events and edge cases
 */

"use strict";

const http = require("http");
const { Server } = require("socket.io");
const { io: ioClient } = require("socket.io-client");
const setupSocketHandlers = require("./socketHandler");
const gameManager = require("./GameManager");

jest.setTimeout(10000);

/**
let httpServer;
let io;
let port;
/** @type {import('socket.io-client').Socket[]} */
let clients = [];

/**
 * Creates and returns a connected socket.io-client socket.
 *
 * @param {number} serverPort
 * @returns {Promise<import('socket.io-client').Socket>}
 */
function connectClient(serverPort) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://localhost:${serverPort}`, {
      transports: ["websocket"],
      forceNew: true,
    });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

/**
 * Emits 'joinSession' and resolves with the server's ack payload.
 *
 * @param {import('socket.io-client').Socket} client
 * @param {string} username
 * @param {string} sessionId
 * @returns {Promise<object>}
 */
function joinSession(client, username, sessionId) {
  return new Promise((resolve) => {
    client.emit("joinSession", { username, sessionId }, (ack) => resolve(ack));
  });
}

/**
 * Connects a new client AND joins a session in one step.
 * The created client is automatically pushed to `clients` for afterEach cleanup.
 *
 * @param {number} serverPort
 * @param {string} username
 * @param {string} sessionId
 * @returns {Promise<{ client: import('socket.io-client').Socket, ack: object }>}
 */
async function connectAndJoin(serverPort, username, sessionId) {
  const client = await connectClient(serverPort);
  clients.push(client);
  const ack = await joinSession(client, username, sessionId);
  return { client, ack };
}

/**
 * Returns a Promise that resolves with the first emission of `eventName` on
 * `socket`. Rejects automatically after `timeoutMs` milliseconds.
 *
 * @param {import('socket.io-client').Socket} socket
 * @param {string} eventName
 * @param {number} [timeoutMs=3000]
 * @returns {Promise<any>}
 */
function waitForEvent(socket, eventName, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out waiting for event "${eventName}" after ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);

    socket.once(eventName, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

/**
 * Emits `event` with `payload` on `socket` and resolves with the server's ack.
 *
 * @param {import('socket.io-client').Socket} socket
 * @param {string} event
 * @param {any} payload
 * @returns {Promise<any>}
 */
function emitWithAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack));
  });
}

/**
 * Creates a fully in-progress game room with exactly 3 connected players.
 *
 * Trivia is configured directly via `session.setTrivia()` to bypass any
 * potential issues with the `setup_game` handler. The `start_game` event is
 * then emitted by the GM and we wait for the `gameStarted` broadcast before
 * resolving, so callers can be sure session.state === 'IN_PROGRESS'.
 *
 * All three clients are pushed into the module-level `clients` array via
 * `connectAndJoin`, so afterEach cleans them up automatically.
 *
 * @param {string} roomId - A unique room identifier for this test.
 * @returns {Promise<{
 *   gm: import('socket.io-client').Socket,
 *   p2: import('socket.io-client').Socket,
 *   p3: import('socket.io-client').Socket,
 *   session: object
 * }>}
 */
async function setupInProgressGame(roomId) {
  const { client: gm } = await connectAndJoin(port, "GameMaster", roomId);
  const { client: p2 } = await connectAndJoin(port, "PlayerTwo", roomId);
  const { client: p3 } = await connectAndJoin(port, "PlayerThree", roomId);

  const session = gameManager.getSession(roomId);

  // Configure trivia directly using the Game class method
  session.setTrivia("What is 2 + 2?", "4");

  // Register the gameStarted listener BEFORE emitting start_game to prevent
  // any race condition between the broadcast and the Promise setup.
  await Promise.all([
    waitForEvent(gm, "gameStarted"),
    emitWithAck(gm, "start_game", {}),
  ]);

  return { gm, p2, p3, session };
}

// ===========================================================================
// Server lifecycle
// ===========================================================================

beforeAll((done) => {
  httpServer = http.createServer();
  io = new Server(httpServer, { cors: { origin: "*" } });
  setupSocketHandlers(io);
  httpServer.listen(0, () => {
    port = httpServer.address().port;
    done();
  });
});

afterAll((done) => {
  io.close(done);
});

beforeEach(() => {
  // Clear any running timers and wipe all sessions between tests.
  gameManager.sessions.forEach((s) => s.clearTimer());
  gameManager.sessions.clear();
  clients = [];
});

afterEach(() => {
  clients.forEach((c) => {
    if (c.connected) c.disconnect();
  });
});

// ===========================================================================
// joinSession
// ===========================================================================

describe("joinSession", () => {
  test("first player gets isGameMaster: true and the session is created with 1 player", async () => {
    const { ack } = await connectAndJoin(port, "Alice", "room-js-01");

    expect(ack).toBeDefined();
    expect(ack.success).toBe(true);
    expect(ack.isGameMaster).toBe(true);

    const session = gameManager.getSession("room-js-01");
    expect(session).toBeDefined();
    expect(session.players.size).toBe(1);
  });

  test("second player gets isGameMaster: false; session has 2 players; gameMasterId unchanged", async () => {
    const { ack: ack1 } = await connectAndJoin(port, "Alice", "room-js-02");

    const session = gameManager.getSession("room-js-02");
    const originalGmId = session.gameMasterId;

    const { ack: ack2 } = await connectAndJoin(port, "Bob", "room-js-02");

    expect(ack1.isGameMaster).toBe(true);
    expect(ack2.isGameMaster).toBe(false);
    expect(session.players.size).toBe(2);
    expect(session.gameMasterId).toBe(originalGmId);
  });

  test("rejects a username shorter than 2 characters with a validation error", async () => {
    const client = await connectClient(port);
    clients.push(client);

    const ack = await joinSession(client, "A", "room-js-03");

    expect(ack.success).toBeUndefined();
    expect(ack.error).toBeDefined();
  });

  test("rejects a sessionId shorter than 3 characters with a validation error", async () => {
    const client = await connectClient(port);
    clients.push(client);

    const ack = await joinSession(client, "Alice", "ab");

    expect(ack.success).toBeUndefined();
    expect(ack.error).toBeDefined();
  });

  test("rejects a duplicate username (case-insensitive) — error matches /username.*taken/i", async () => {
    await connectAndJoin(port, "Alice", "room-js-04");

    const client2 = await connectClient(port);
    clients.push(client2);
    const ack = await joinSession(client2, "alice", "room-js-04");

    expect(ack.error).toMatch(/username.*taken/i);
  });

  test("broadcasts sessionUpdate to existing room members when a new player joins", async () => {
    const { client: c1 } = await connectAndJoin(port, "Alice", "room-js-05");

    // Register listener BEFORE triggering the second join to avoid any race.
    const updatePromise = waitForEvent(c1, "sessionUpdate");

    await connectAndJoin(port, "Bob", "room-js-05");

    const update = await updatePromise;
    expect(update).toBeDefined();
    expect(update.playerCount).toBe(2);
  });

  test("blocks joining a session whose state is already IN_PROGRESS", async () => {
    await connectAndJoin(port, "Alice", "room-js-06");

    // Force state directly — avoids needing a fully running game.
    const session = gameManager.getSession("room-js-06");
    session.state = "IN_PROGRESS";

    const client2 = await connectClient(port);
    clients.push(client2);
    const ack = await joinSession(client2, "Bob", "room-js-06");

    expect(ack.success).toBeUndefined();
    expect(ack.error).toBeDefined();
  });
});

// ===========================================================================
// setup_game
// ===========================================================================

describe("setup_game", () => {
  test("GM can set the question; session.question is updated in the server state", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "setup-01");
    await connectAndJoin(port, "P2", "setup-01");

    const ack = await emitWithAck(gm, "setup_game", {
      question: "What is the speed of light?",
      options: ["300,000 km/s", "150,000 km/s"],
    });

    expect(ack.success).toBe(true);

    const session = gameManager.getSession("setup-01");
    expect(session.question).toBe("What is the speed of light?");
  });

  test("non-GM receives an error matching /unauthorized/i", async () => {
    await connectAndJoin(port, "GM", "setup-02");
    const { client: nonGm } = await connectAndJoin(port, "NotGM", "setup-02");

    const ack = await emitWithAck(nonGm, "setup_game", {
      question: "What is the speed of light?",
      options: ["300,000 km/s", "150,000 km/s"],
    });

    expect(ack.error).toMatch(/unauthorized/i);
  });

  test("a question shorter than 5 characters returns a validation error", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "setup-03");

    const ack = await emitWithAck(gm, "setup_game", {
      question: "Hi?",
      options: ["Yes", "No"],
    });

    expect(ack.error).toBeDefined();
  });

  test("a payload with fewer than 2 options returns a validation error", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "setup-04");

    const ack = await emitWithAck(gm, "setup_game", {
      question: "What is the capital of France?",
      options: ["Paris"],
    });

    expect(ack.error).toBeDefined();
  });

  test("blocked when session state is not LOBBY — error matches /invalid state/i", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "setup-05");
    const session = gameManager.getSession("setup-05");
    session.state = "IN_PROGRESS";

    const ack = await emitWithAck(gm, "setup_game", {
      question: "What is the capital of France?",
      options: ["Paris", "Lyon"],
    });

    expect(ack.error).toMatch(/invalid state/i);
  });

  test("a system chatMessage is broadcast to the room after a successful setup", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "setup-06");
    const { client: p2 } = await connectAndJoin(port, "P2", "setup-06");

    // Must register before emitting to avoid missing a fast delivery.
    const chatPromise = waitForEvent(p2, "chatMessage");

    await emitWithAck(gm, "setup_game", {
      question: "What is the capital of France?",
      options: ["Paris", "Lyon"],
    });

    const chat = await chatPromise;
    expect(chat.sender).toBe("System");
    expect(chat.message).toMatch(/game has been set up/i);
  });
});

// ===========================================================================
// start_game
// ===========================================================================

describe("start_game", () => {
  test("blocked when there are fewer than 3 players — error matches /not enough players/i", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "start-01");
    await connectAndJoin(port, "P2", "start-01");

    const session = gameManager.getSession("start-01");
    session.setTrivia("What is 2+2?", "4");

    const ack = await emitWithAck(gm, "start_game", {});
    expect(ack.error).toMatch(/not enough players/i);
  });

  test("blocked when question/answer are not set — error matches /missing|data/i", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "start-02");
    await connectAndJoin(port, "P2", "start-02");
    await connectAndJoin(port, "P3", "start-02");

    // Trivia intentionally NOT configured.
    const ack = await emitWithAck(gm, "start_game", {});
    expect(ack.error).toMatch(/missing|data/i);
  });

  test("non-GM receives an error matching /unauthorized/i", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "start-03");
    const { client: p2 } = await connectAndJoin(port, "P2", "start-03");
    await connectAndJoin(port, "P3", "start-03");

    const session = gameManager.getSession("start-03");
    session.setTrivia("What is 2+2?", "4");

    const ack = await emitWithAck(p2, "start_game", {});
    expect(ack.error).toMatch(/unauthorized/i);
  });

  test("with 3 players and trivia set: all 3 receive gameStarted with correct question and timeoutSec: 60; session.state becomes IN_PROGRESS", async () => {
    const roomId = "start-04";
    const { client: gm } = await connectAndJoin(port, "GM", roomId);
    const { client: p2 } = await connectAndJoin(port, "P2", roomId);
    const { client: p3 } = await connectAndJoin(port, "P3", roomId);

    const session = gameManager.getSession(roomId);
    session.setTrivia("What is 2+2?", "4");

    // All three listeners must be registered BEFORE the emit so none are missed.
    const [gmStarted, p2Started, p3Started] = await Promise.all([
      waitForEvent(gm, "gameStarted"),
      waitForEvent(p2, "gameStarted"),
      waitForEvent(p3, "gameStarted"),
      emitWithAck(gm, "start_game", {}),
    ]);

    expect(gmStarted.question).toBe("What is 2+2?");
    expect(gmStarted.timeoutSec).toBe(60);
    expect(p2Started.timeoutSec).toBe(60);
    expect(p3Started.timeoutSec).toBe(60);
    expect(session.state).toBe("IN_PROGRESS");
  });
});

// ===========================================================================
// submit_answer
// ===========================================================================

describe("submit_answer", () => {
  test("correct answer: winner receives game_ended_win; all other connected players receive game_ended_loss", async () => {
    const roomId = "sub-01";
    const { gm, p2, p3 } = await setupInProgressGame(roomId);

    // Register all listeners BEFORE emitting so no event is dropped.
    const [win, gmLoss, p3Loss] = await Promise.all([
      waitForEvent(p2, "game_ended_win"),
      waitForEvent(gm, "game_ended_loss"),
      waitForEvent(p3, "game_ended_loss"),
      emitWithAck(p2, "submit_answer", { guess: "4" }),
    ]);

    expect(win).toBeDefined();
    expect(gmLoss).toBeDefined();
    expect(p3Loss).toBeDefined();
  });

  test("wrong answer: player gets answerResult { correct: false, attemptsLeft: 2 }; room gets chatMessage", async () => {
    const roomId = "sub-02";
    const { gm, p2 } = await setupInProgressGame(roomId);

    // Register listeners BEFORE emitting to guard against rapid delivery.
    const answerResultPromise = waitForEvent(p2, "answerResult");
    const chatPromise = waitForEvent(gm, "chatMessage");

    await emitWithAck(p2, "submit_answer", { guess: "wrong answer" });

    const [answerResult, chat] = await Promise.all([
      answerResultPromise,
      chatPromise,
    ]);

    expect(answerResult.correct).toBe(false);
    expect(answerResult.attemptsLeft).toBe(2);
    expect(chat.sender).toBe("System");
    expect(chat.message).toMatch(/guessed incorrectly/i);
  });

  test("player with attemptsLeft set to 0 directly receives an error matching /no attempts left/i", async () => {
    const roomId = "sub-03";
    const { p2, session } = await setupInProgressGame(roomId);

    // Drain attempts directly on the server-side player object.
    const player = session.players.get(p2.id);
    player.attemptsLeft = 0;

    const ack = await emitWithAck(p2, "submit_answer", { guess: "something" });
    expect(ack.error).toMatch(/no attempts left/i);
  });

  test("GM cannot submit an answer — error matches /game master.*cannot|cannot.*guess/i", async () => {
    const roomId = "sub-04";
    const { gm } = await setupInProgressGame(roomId);

    const ack = await emitWithAck(gm, "submit_answer", { guess: "4" });
    expect(ack.error).toMatch(/game master.*cannot|cannot.*guess/i);
  });

  test("game not IN_PROGRESS (LOBBY state): error matches /not active/i", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "sub-05");
    const { client: p2 } = await connectAndJoin(port, "P2", "sub-05");
    await connectAndJoin(port, "P3", "sub-05");
    // Game was never started — state is LOBBY.

    const ack = await emitWithAck(p2, "submit_answer", { guess: "something" });
    expect(ack.error).toMatch(/not active/i);
  });

  test("empty guess string fails validation and returns an error", async () => {
    const roomId = "sub-06";
    const { p2 } = await setupInProgressGame(roomId);

    const ack = await emitWithAck(p2, "submit_answer", { guess: "" });
    expect(ack.error).toBeDefined();
  });
});

// ===========================================================================
// send_chat
// ===========================================================================

describe("send_chat", () => {
  test("valid message from a regular player broadcasts chatMessage with the correct sender name", async () => {
    const { client: gm } = await connectAndJoin(port, "GameMaster", "chat-01");
    const { client: p2 } = await connectAndJoin(port, "PlayerTwo", "chat-01");

    const chatPromise = waitForEvent(gm, "chatMessage");

    p2.emit("send_chat", { message: "Hello everyone!" });

    const chat = await chatPromise;
    expect(chat.sender).toBe("PlayerTwo");
    expect(chat.message).toBe("Hello everyone!");
  });

  test('chatMessage from the GM has a sender name that includes "(Game Master)"', async () => {
    const { client: gm } = await connectAndJoin(port, "GameMaster", "chat-02");
    const { client: p2 } = await connectAndJoin(port, "PlayerTwo", "chat-02");

    const chatPromise = waitForEvent(p2, "chatMessage");

    gm.emit("send_chat", { message: "Welcome to the game!" });

    const chat = await chatPromise;
    expect(chat.sender).toMatch(/game master/i);
    expect(chat.message).toBe("Welcome to the game!");
  });

  test("empty message — no chatMessage event is emitted within 300ms", async () => {
    const { client: gm } = await connectAndJoin(port, "GameMaster", "chat-03");
    const { client: p2 } = await connectAndJoin(port, "PlayerTwo", "chat-03");

    let received = false;
    const onChat = () => {
      received = true;
    };
    p2.on("chatMessage", onChat);

    gm.emit("send_chat", { message: "" });

    await new Promise((resolve) => setTimeout(resolve, 300));
    p2.off("chatMessage", onChat);

    expect(received).toBe(false);
  });

  test("message exceeding 250 characters — no chatMessage event is emitted", async () => {
    const { client: gm } = await connectAndJoin(port, "GameMaster", "chat-04");
    const { client: p2 } = await connectAndJoin(port, "PlayerTwo", "chat-04");

    let received = false;
    const onChat = () => {
      received = true;
    };
    p2.on("chatMessage", onChat);

    gm.emit("send_chat", { message: "x".repeat(251) });

    await new Promise((resolve) => setTimeout(resolve, 300));
    p2.off("chatMessage", onChat);

    expect(received).toBe(false);
  });
});

// ===========================================================================
// disconnect
// ===========================================================================

describe("disconnect", () => {
  test("last player disconnecting causes the session to be deleted from gameManager", async () => {
    const { client: solo } = await connectAndJoin(port, "Solo", "disc-01");

    solo.disconnect();

    // Allow the server event loop to fully process the disconnect.
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(gameManager.getSession("disc-01")).toBeUndefined();
  });

  test("remaining players receive sessionUpdate with the correct (decremented) playerCount", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "disc-02");
    const { client: p2 } = await connectAndJoin(port, "P2", "disc-02");
    const { client: p3 } = await connectAndJoin(port, "P3", "disc-02");

    // Register before disconnecting so the event is not missed.
    const updatePromise = waitForEvent(gm, "sessionUpdate");

    p3.disconnect();

    const update = await updatePromise;
    expect(update.playerCount).toBe(2);
  });

  test("GM disconnect → next player becomes new GM; room receives chatMessage about it; session.gameMasterId changes", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "disc-03");
    const { client: p2 } = await connectAndJoin(port, "P2", "disc-03");
    await connectAndJoin(port, "P3", "disc-03");

    const session = gameManager.getSession("disc-03");
    const originalGmId = session.gameMasterId;

    // Collect ALL chatMessage events after the disconnect — the handler emits
    // two: "X left the session." then "Y is the new Game Master."
    const receivedChats = [];
    const collectChat = (msg) => receivedChats.push(msg);
    p2.on("chatMessage", collectChat);

    gm.disconnect();

    // Allow enough time for both chatMessage emissions to arrive.
    await new Promise((resolve) => setTimeout(resolve, 500));
    p2.off("chatMessage", collectChat);

    const newGmMsg = receivedChats.find((m) =>
      /new game master/i.test(m.message),
    );
    expect(newGmMsg).toBeDefined();
    expect(session.gameMasterId).not.toBe(originalGmId);
  });

  test("non-GM disconnect → gameMasterId remains unchanged", async () => {
    const { client: gm } = await connectAndJoin(port, "GM", "disc-04");
    const { client: p2 } = await connectAndJoin(port, "P2", "disc-04");
    await connectAndJoin(port, "P3", "disc-04");

    const session = gameManager.getSession("disc-04");
    const originalGmId = session.gameMasterId;

    p2.disconnect();

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(session.gameMasterId).toBe(originalGmId);
  });

  test("GM disconnecting during an IN_PROGRESS game causes session.state to become END_ROUND", async () => {
    const roomId = "disc-05";
    const { gm, session } = await setupInProgressGame(roomId);

    expect(session.state).toBe("IN_PROGRESS");

    gm.disconnect();

    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(session.state).toBe("END_ROUND");
  });
});
