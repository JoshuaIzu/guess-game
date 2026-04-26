const gameManager = require("./GameManager");
const { schemas, validatePayload } = require("./validation");
const { generateTriviaQuestion } = require("./aiQuestionService");


const SYSTEM_CONSTANTS = {
  GAME_TIMEOUT_MS: 40000,
  POINTS_FOR_WIN: 10,
  MAX_ATTEMPTS: 3,
  MIN_PLAYERS_TO_START: 3,
  MAX_ROUNDS: 5,
};

function setupSocketHandlers(io) {
  io.on("connection", (socket) => {
    socket.on("joinSession", (payload, callback) => {
      const validation = validatePayload(schemas.joinSession, payload);
      if (!validation.success) return callback({ error: validation.errors[0] });

      const { sessionId, username } = validation.data;

      try {
        const session = gameManager.createOrJoinSession(
          sessionId,
          socket.id,
          username,
        );
        socket.join(sessionId);
        socket.data.sessionId = sessionId;

        if (!session.maxRounds) {
          session.maxRounds = SYSTEM_CONSTANTS.MAX_ROUNDS;
        }

        io.to(sessionId).emit("sessionUpdate", sanitizeSessionData(session));
        callback({
          success: true,
          isGameMaster: session.gameMasterId === socket.id,
        });

        io.to(sessionId).emit("chatMessage", {
          sender: "System",
          message: `${username} joined the session. Active Players: ${session.players.size}`,
        });
      } catch (error) {
        callback({ error: error.message });
      }
    });

    socket.on("setup_game", (payload, callback) => {
      const validation = validatePayload(schemas.setUpGame, payload);
      if (!validation.success) return callback({ error: validation.errors[0] });

      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);

      if (!session)
        return callback({ error: "Session contextual data not found." });
      if (session.gameMasterId !== socket.id)
        return callback({ error: "Unauthorized." });
      if (session.state !== "LOBBY")
        return callback({ error: "Invalid State." });

      session.question = validation.data.question;
      session.answer = validation.data.answer.toLowerCase();

      io.to(sessionId).emit("chatMessage", {
        sender: "System",
        message: `Game has been set up. Question: ${session.question}`,
      });
      callback({ success: true });
    });

    socket.on("setup_game_ai", async (payload, callback) => {
  const validation = validatePayload(schemas.setUpGameAi, payload);
  if (!validation.success) return callback({ error: validation.errors[0] });

  const sessionId = socket.data.sessionId;
  const session = gameManager.getSession(sessionId);

  if (!session) return callback({ error: "Session contextual data not found." });
  if (session.gameMasterId !== socket.id) return callback({ error: "Unauthorized." });
  if (session.state !== "LOBBY") return callback({ error: "Invalid State." });

  try {
    io.to(sessionId).emit("chatMessage", {
      sender: "System",
      message: `Game master is consulting Ai for trivia question`
    });

    const aiResult = await generateTriviaQuestion({ // Fixed function name
      topic: validation.data.topic,
      difficulty: validation.data.difficulty
    });

    session.question = aiResult.question;
    session.answer = aiResult.answer.toLowerCase();

    io.to(sessionId).emit("chatMessage", { // Fixed syntax
      sender: 'System',
      message: 'Game master has locked an AI generated question. Waiting for initiation...'
    });

    callback({ success: true, data: aiResult });
  } catch (error) {
    callback({ error: error.message || "AI generation failed." });
  }
});
    socket.on("transfer_gm", (payload, callback = () =>{}) =>{
      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);

      if (!session) return callback({error: "Session data not found" });
      if (session.gameMasterId !== socket.id) return callback({error: "Unauthorized" });

      const targetName = String(payload?.username || "").trim();
      if (!targetName) return callback({error: "Username is required." });

      const targetPlayer = Array.from(session.players.values()).find( (p) => p.username === targetName, );
      if (!targetPlayer) return callback({ error: "Target player not found." });

      session.gameMasterId = targetPlayer.id;

      io.to(sessionId).emit("sessionUpdate", sanitizeSessionData(session));
      io.to(sessionId).emit("chatMessage", {
        sender: "System",
        message: `Game Master has been transferred ${targetPlayer.username}`
      });

      callback({ success: true });
    })

    socket.on("restart_session", (_, callback = () => {}) => {
      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);

      if (!session) return callback({ error: "Session data not found." });
      if (session.gameMasterId !== socket.id) return callback({ error: "Unauthorized. "});

      if (session.timer) {
        clearTimeout(session.timer);
        session.timer = null;
      }

      session.state = "LOBBY";
      session.currentRound = 0;
      session.finalWinnerDeclared = false;
      session.question = null;
      session.answer = null;

      session.players.forEach((p) => {
        p.score = 0;
        p.attemptsLeft = SYSTEM_CONSTANTS.MAX_ATTEMPTS;
      });

      io.to(sessionId).emit("sessionUpdate", sanitizeSessionData(session));
      io.to(sessionId).emit("chatMessage", {
        sender: "System",
        message: "Session had been restarted by the Game Master.",
      });

      callback({ success: true });
    })

    socket.on("start_game", (_, callback) => {
      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);

      if (!session)
        return callback({ error: "Session contextual data not found." });
      if (session.gameMasterId !== socket.id)
        return callback({ error: "Unauthorized." });
      if (session.players.size < SYSTEM_CONSTANTS.MIN_PLAYERS_TO_START) {
        return callback({
          error: `Not enough players to start the game. Requires ${SYSTEM_CONSTANTS.MIN_PLAYERS_TO_START}.`,
        });
      }
      if (!session.question || !session.answer) {
        return callback({ error: "Data requirement missing." });
      }
      if (session.state === "COMPLETED" || session.finalWinnerDeclared) {
        return callback({
          error: "Session is complete. Start a new session to play again.",
        });
      }
      if (session.currentRound >= SYSTEM_CONSTANTS.MAX_ROUNDS) {
        return callback({
          error: "Maximum rounds reached. Session is complete.",
        });
      }

      session.maxRounds = SYSTEM_CONSTANTS.MAX_ROUNDS;
      session.currentRound += 1;
      session.state = "IN_PROGRESS";

      session.players.forEach((player) => {
        player.attemptsLeft = SYSTEM_CONSTANTS.MAX_ATTEMPTS;
      });

      io.to(sessionId).emit("gameStarted", {
        question: session.question,
        timeoutSec: SYSTEM_CONSTANTS.GAME_TIMEOUT_MS / 1000,
        currentRound: session.currentRound,
        maxRounds: session.maxRounds,
      });

      session.timer = setTimeout(() => {
        handleGameTimeout(io, sessionId);
      }, SYSTEM_CONSTANTS.GAME_TIMEOUT_MS);
      session.timer?.unref?.();

      callback({ success: true });
    });

    socket.on("submit_answer", (payload, callback) => {
      const validation = validatePayload(schemas.guess, payload);
      if (!validation.success) return callback({ error: validation.errors[0] });

      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);

      if (!session || session.state !== "IN_PROGRESS")
        return callback({ error: "Game not active." });
      if (socket.id === session.gameMasterId)
        return callback({
          error: "Game manager cannot guess or submit answers.",
        });

      const player = session.players.get(socket.id);
      if (!player) return callback({ error: "Player not found in session." });
      if (player.attemptsLeft <= 0)
        return callback({ error: "No attempts left." });

      player.attemptsLeft -= 1;
      const guess = validation.data.guess.toLowerCase().trim();
      const answer = session.answer.toLowerCase().trim();
      const isCorrect = guess === answer ||
                                        (guess.length >= 3 && answer.includes(guess)) ||
                                        (answer.length <= 3 && guess.includes(answer));

      if (isCorrect) {
        handleGameWin(io, session, sessionId, player, socket);
      } else {
        socket.emit("answerResult", {
          correct: false,
          attemptsLeft: player.attemptsLeft,
        });
        io.to(sessionId).emit("chatMessage", {
          sender: "System",
          message: `${player.username} guessed incorrectly`,
        });
      }

      callback({ success: true });
    });

    socket.on("end_session", (_, callback) => {
      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);

      if (!session)
        return callback({ error: "Session contextual data not found." });
      if (session.gameMasterId !== socket.id)
        return callback({ error: "Unauthorized." });

      if (session.timer) {
        clearTimeout(session.timer);
        session.timer = null;
      }

      session.state = "COMPLETED";
      session.finalWinnerDeclared = true;
      session.question = null;
      session.answer = null;

      const { leaderboard, topScore, winners } =
        calculateLeaderboardAndWinners(session);

      io.to(sessionId).emit("sessionEnded", {
        reason: "Ended by Game Master",
        roundsPlayed: session.currentRound,
        maxRounds: session.maxRounds || SYSTEM_CONSTANTS.MAX_ROUNDS,
        topScore,
        winners,
        leaderboard,
      });

      io.to(sessionId).emit("sessionUpdate", sanitizeSessionData(session));
      callback({ success: true });
    });

    socket.on("send_chat", (payload) => {
      const validation = validatePayload(schemas.chatMessage, payload);
      if (!validation.success) return;

      const sessionId = socket.data.sessionId;
      const session = gameManager.getSession(sessionId);
      if (!session) return;

      const player = session.players.get(socket.id);
      if (!player) return;

      const senderName =
        session.gameMasterId === socket.id
          ? `${player.username} (Game Master)`
          : player.username;

      io.to(sessionId).emit("chatMessage", {
        sender: senderName,
        message: validation.data.message,
      });
    });

    socket.on("disconnect", () => {
      const sessionId = socket.data.sessionId;
      if (!sessionId) return;

      const disconnectedSocketId = socket.id;

      const graceTimer = setTimeout(() => {
        const session = gameManager.getSession(sessionId);
        if (!session) return;

        // If the player already rejoined/was already removed
        if (!session.players.has(disconnectedSocketId)) return;
        const username =
          session.players.get(disconnectedSocketId)?.username || "A player";

        const { removedFromSession, isSessionEmpty, newGmAssigned } =
          gameManager.removePlayer(disconnectedSocketId);

        if (removedFromSession && !isSessionEmpty) {
          const updatedSession = gameManager.getSession(removedFromSession);
          if (!updatedSession) return;

          io.to(removedFromSession).emit(
            "sessionUpdate",
            sanitizeSessionData(updatedSession),
          );
          io.to(removedFromSession).emit("chatMessage", {
            sender: "System",
            message: `${username} left the session. Active Players: ${updatedSession.players.size}`,
          });

          if (newGmAssigned) {
            const newGm = updatedSession.players.get(
              updatedSession.gameMasterId,
            )?.username;
            if (newGm) {
              io.to(removedFromSession).emit("chatMessage", {
                sender: "System",
                message: `${newGm} is the new Game Master.`,
              });
            }
          }
        }
      }, 10000);

      graceTimer?.unref?.();
    });

  });
}

function calculateLeaderboardAndWinners(session) {
  const leaderboard = Array.from(session.players.values())
    .map((p) => ({ username: p.username, score: p.score }))
    .sort((a, b) => b.score - a.score);

  const topScore = leaderboard.length ? leaderboard[0].score : 0;
  const winners = leaderboard
    .filter((p) => p.score === topScore)
    .map((p) => p.username);

  return { leaderboard, topScore, winners };
}

function handleGameWin(io, session, sessionId, winningPlayer, winningSocket) {
  if (session.state !== "IN_PROGRESS") return;

  clearTimeout(session.timer);
  session.timer = null;
  session.state = "END_ROUND";

  winningPlayer.score += SYSTEM_CONSTANTS.POINTS_FOR_WIN;

  winningSocket.emit("game_ended_win", {
    message: `You have won! Points awarded: ${SYSTEM_CONSTANTS.POINTS_FOR_WIN}`,
  });
  winningSocket.broadcast.to(sessionId).emit("game_ended_loss", {
    winnerName: `${winningPlayer.username} has won the game!`,
    message: `${winningPlayer.username} has won the game!, Answer: ${session.answer}`,
  });

  maybeFinalizeSessionOrPrepareNextRound(io, session, sessionId);
}

function handleGameTimeout(io, sessionId) {
  const session = gameManager.getSession(sessionId);
  if (!session || session.state !== "IN_PROGRESS") return;

  session.timer = null;
  session.state = "END_ROUND";

  io.to(sessionId).emit("game_ended_timeout", {
    message: `Time's up! The correct answer was: ${session.answer}`,
  });

  maybeFinalizeSessionOrPrepareNextRound(io, session, sessionId);
}

function maybeFinalizeSessionOrPrepareNextRound(io, session, sessionId) {
  if (session.currentRound >= session.maxRounds) {
    const { leaderboard, topScore, winners } =
      calculateLeaderboardAndWinners(session);

    session.state = "COMPLETED";
    session.finalWinnerDeclared = true;
    session.question = null;
    session.answer = null;

    io.to(sessionId).emit("sessionEnded", {
      roundsPlayed: session.currentRound,
      maxRounds: session.maxRounds,
      topScore,
      winners,
      leaderboard,
    });

    io.to(sessionId).emit("sessionUpdate", sanitizeSessionData(session));
    return;
  }

  resetRoundKeepGameMaster(io, session, sessionId);
}

function resetRoundKeepGameMaster(io, session, sessionId) {
  session.question = null;
  session.answer = null;

  const roundTimeout = setTimeout(() => {
    session.state = "LOBBY";

    const gm = session.players.get(session.gameMasterId);
    const gmName = gm ? gm.username : "Current Game Master";

    io.to(sessionId).emit("sessionUpdate", sanitizeSessionData(session));
    io.to(sessionId).emit("chatMessage", {
      sender: "System",
      message: `Round ${session.currentRound} complete. Next round setup: ${gmName} remains the Game Master.`,
    });
  }, 1000);
  roundTimeout?.unref?.();
}

function sanitizeSessionData(session) {
  return {
    state: session.state,
    playerCount: session.players.size,
    currentRound: session.currentRound || 0,
    maxRounds: session.maxRounds || 0,
    finalWinnerDeclared: !!session.finalWinnerDeclared,
    players: Array.from(session.players.values()).map((player) => ({
      username: player.username,
      score: player.score,
      isGameMaster: player.id === session.gameMasterId,
    })),
  };
}

module.exports = setupSocketHandlers;
