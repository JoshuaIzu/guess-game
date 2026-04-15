const { schemas, validatePayload } = require("./validation");

describe("Validation", () => {
  describe("joinSession schema", () => {
    test("accepts valid join data", () => {
      const result = validatePayload(schemas.joinSession, {
        username: "PlayerOne",
        sessionId: "Room123",
      });

      expect(result.success).toBe(true);
      expect(result.data.username).toBe("PlayerOne");
      expect(result.data.sessionId).toBe("Room123");
    });

    test("rejects username shorter than 2 characters", () => {
      const result = validatePayload(schemas.joinSession, {
        username: "A",
        sessionId: "Room123",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("at least 2 characters");
    });

    test("rejects sessionId shorter than 3 characters", () => {
      const result = validatePayload(schemas.joinSession, {
        username: "PlayerOne",
        sessionId: "ab",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("at least 3 characters");
    });

    test("trims leading and trailing whitespace from both fields", () => {
      const result = validatePayload(schemas.joinSession, {
        username: "  Alice  ",
        sessionId: "  Room1  ",
      });

      expect(result.success).toBe(true);
      expect(result.data.username).toBe("Alice");
      expect(result.data.sessionId).toBe("Room1");
    });

    test("rejects missing username", () => {
      const result = validatePayload(schemas.joinSession, {
        sessionId: "Room123",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toBeDefined();
    });

    test("rejects missing sessionId", () => {
      const result = validatePayload(schemas.joinSession, {
        username: "PlayerOne",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toBeDefined();
    });
  });

  describe("setUpGame schema", () => {
    test("accepts valid game setup data with answer", () => {
      const result = validatePayload(schemas.setUpGame, {
        question: "What is the capital of France?",
        answer: "Paris"
      });

      expect(result.success).toBe(true);
      expect(result.data.question).toBe("What is the capital of France?");
      expect(result.data.answer).toBe("Paris");
    });

    test("rejects a missing answer", () => {
      const result = validatePayload(schemas.setUpGame, {
        question: "What is the capital of France?",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toBeDefined();
    });
  });

  describe("guess schema", () => {
    test("accepts a valid guess", () => {
      const result = validatePayload(schemas.guess, { guess: "Paris" });

      expect(result.success).toBe(true);
      expect(result.data.answer).toHaveLength(3);
    });

    test("rejects a question shorter than 5 characters", () => {
      const result = validatePayload(schemas.setUpGame, {
        question: "Hi?",
        answer: "Paris",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("at least 5 characters");
    });

  
 
    test("rejects a missing answer field", () => {
      const result = validatePayload(schemas.setUpGame, {
        question: "What is the capital of France?",
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toBeDefined();
    });

    test("trims whitespace from the question", () => {
      const result = validatePayload(schemas.setUpGame, {
        question: "  What is the capital of France?  ",
        answer: "Paris",
      });

      expect(result.success).toBe(true);
      expect(result.data.question).toBe("What is the capital of France?");
    });
  });

  describe("guess schema", () => {
    test("accepts a valid guess", () => {
      const result = validatePayload(schemas.guess, { guess: "Paris" });

      expect(result.success).toBe(true);
      expect(result.data.guess).toBe("Paris");
    });

    test("rejects an empty guess", () => {
      const result = validatePayload(schemas.guess, { guess: "" });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("Guess cannot be empty");
    });

    test("rejects a guess exceeding 50 characters", () => {
      const result = validatePayload(schemas.guess, {
        guess: "A".repeat(51),
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("too long");
    });

    test("accepts a guess of exactly 50 characters", () => {
      const result = validatePayload(schemas.guess, {
        guess: "A".repeat(50),
      });

      expect(result.success).toBe(true);
    });

    test("trims whitespace from the guess", () => {
      const result = validatePayload(schemas.guess, { guess: "  Paris  " });

      expect(result.success).toBe(true);
      expect(result.data.guess).toBe("Paris");
    });
  });

  describe("chatMessage schema", () => {
    test("accepts a valid message", () => {
      const result = validatePayload(schemas.chatMessage, {
        message: "Hello everyone!",
      });

      expect(result.success).toBe(true);
      expect(result.data.message).toBe("Hello everyone!");
    });

    test("rejects an empty message", () => {
      const result = validatePayload(schemas.chatMessage, { message: "" });

      expect(result.success).toBe(false);
    });

    test("rejects a message exceeding 250 characters", () => {
      const result = validatePayload(schemas.chatMessage, {
        message: "x".repeat(251),
      });

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("too long");
    });

    test("accepts a message of exactly 250 characters", () => {
      const result = validatePayload(schemas.chatMessage, {
        message: "x".repeat(250),
      });

      expect(result.success).toBe(true);
    });

    test("rejects a missing message field", () => {
      const result = validatePayload(schemas.chatMessage, {});

      expect(result.success).toBe(false);
      expect(result.errors[0]).toBeDefined();
    });
  });
});
