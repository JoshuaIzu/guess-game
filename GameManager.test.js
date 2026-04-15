const gameManager = require("./GameManager");

describe("GameManager", () => {
  beforeEach(() => {
    gameManager.sessions.clear();
  });

  describe("createOrJoinSession", () => {
    test("creates a new session and assigns the first player as Game Master", () => {
      const session = gameManager.createOrJoinSession(
        "Room1",
        "socket_A",
        "Alice",
      );

      expect(session.id).toBe("Room1");
      expect(session.state).toBe("LOBBY");
      expect(session.gameMasterId).toBe("socket_A");
      expect(session.players.size).toBe(1);
    });

    test("second player joins the same session without becoming Game Master", () => {
      gameManager.createOrJoinSession("Room1", "socket_A", "Alice");
      const session = gameManager.createOrJoinSession(
        "Room1",
        "socket_B",
        "Bob",
      );

      expect(session.players.size).toBe(2);
      expect(session.gameMasterId).toBe("socket_A");
    });

    test("creates separate sessions for different room IDs", () => {
      gameManager.createOrJoinSession("RoomA", "socket_A", "Alice");
      gameManager.createOrJoinSession("RoomB", "socket_B", "Bob");

      expect(gameManager.sessions.size).toBe(2);
    });

    test("rejects a duplicate username (case-insensitive)", () => {
      gameManager.createOrJoinSession("Room1", "socket_A", "Alice");

      expect(() => {
        gameManager.createOrJoinSession("Room1", "socket_B", "alice");
      }).toThrow("Username is already taken, Please choose another one");
    });

    test("rejects a new player when the game is IN_PROGRESS", () => {
      const session = gameManager.createOrJoinSession(
        "Room1",
        "socket_A",
        "Alice",
      );
      session.state = "IN_PROGRESS";

      expect(() => {
        gameManager.createOrJoinSession("Room1", "socket_B", "Bob");
      }).toThrow("Game is currently in progress, Joining is locked");
    });
  });

  describe("removePlayer", () => {
    test("deletes the session entirely when the last player leaves", () => {
      gameManager.createOrJoinSession("Room1", "socket_A", "Alice");

      const result = gameManager.removePlayer("socket_A");

      expect(result.isSessionEmpty).toBe(true);
      expect(gameManager.sessions.has("Room1")).toBe(false);
    });

    test("transfers Game Master to the next player when the GM leaves", () => {
      gameManager.createOrJoinSession("Room1", "socket_A", "Alice");
      gameManager.createOrJoinSession("Room1", "socket_B", "Bob");

      const result = gameManager.removePlayer("socket_A");
      const session = gameManager.getSession("Room1");

      expect(result.newGmAssigned).toBe(true);
      expect(session.gameMasterId).toBe("socket_B");
    });

    test("does NOT reassign Game Master when a non-GM leaves", () => {
      gameManager.createOrJoinSession("Room1", "socket_A", "Alice");
      gameManager.createOrJoinSession("Room1", "socket_B", "Bob");

      const result = gameManager.removePlayer("socket_B");
      const session = gameManager.getSession("Room1");

      expect(result.newGmAssigned).toBe(false);
      expect(session.gameMasterId).toBe("socket_A");
    });

    test("returns removedFromSession as null for an unknown socket", () => {
      const result = gameManager.removePlayer("nonexistent_socket");

      expect(result.removedFromSession).toBeNull();
    });
  });

  describe("getSession", () => {
    test("returns the session object for a known room", () => {
      gameManager.createOrJoinSession("Room1", "socket_A", "Alice");

      expect(gameManager.getSession("Room1")).toBeDefined();
    });

    test("returns undefined for an unknown room", () => {
      expect(gameManager.getSession("no-such-room")).toBeUndefined();
    });
  });
});
