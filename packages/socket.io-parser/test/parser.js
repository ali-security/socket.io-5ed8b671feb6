const { PacketType, Decoder, Encoder, isPacketValid } = require("..");
const expect = require("expect.js");
const helpers = require("./helpers.js");

describe("socket.io-parser", () => {
  it("exposes types", () => {
    expect(PacketType.CONNECT).to.be.a("number");
    expect(PacketType.DISCONNECT).to.be.a("number");
    expect(PacketType.EVENT).to.be.a("number");
    expect(PacketType.ACK).to.be.a("number");
    expect(PacketType.CONNECT_ERROR).to.be.a("number");
    expect(PacketType.BINARY_EVENT).to.be.a("number");
    expect(PacketType.BINARY_ACK).to.be.a("number");
  });

  it("encodes connection", () => {
    return helpers.test({
      type: PacketType.CONNECT,
      nsp: "/woot",
      data: {
        token: "123",
      },
    });
  });

  it("encodes disconnection", () => {
    return helpers.test({
      type: PacketType.DISCONNECT,
      nsp: "/woot",
    });
  });

  it("encodes an event", () => {
    return helpers.test({
      type: PacketType.EVENT,
      data: ["a", 1, {}],
      nsp: "/",
    });
  });

  it("encodes an event (with an integer as event name)", () => {
    return helpers.test({
      type: PacketType.EVENT,
      data: [1, "a", {}],
      nsp: "/",
    });
  });

  it("encodes an event (with ack)", () => {
    return helpers.test({
      type: PacketType.EVENT,
      data: ["a", 1, {}],
      id: 1,
      nsp: "/test",
    });
  });

  it("encodes an ack", () => {
    return helpers.test({
      type: PacketType.ACK,
      data: ["a", 1, {}],
      id: 123,
      nsp: "/",
    });
  });

  it("encodes an connect error", () => {
    return helpers.test({
      type: PacketType.CONNECT_ERROR,
      data: "Unauthorized",
      nsp: "/",
    });
  });

  it("encodes an connect error (with object)", () => {
    return helpers.test({
      type: PacketType.CONNECT_ERROR,
      data: {
        message: "Unauthorized",
      },
      nsp: "/",
    });
  });

  it("throws an error when encoding circular objects", () => {
    const a = {};
    a.b = a;

    const data = {
      type: PacketType.EVENT,
      data: a,
      id: 1,
      nsp: "/",
    };

    const encoder = new Encoder();

    expect(() => encoder.encode(data)).to.throwException();
  });

  it("decodes a bad binary packet", () => {
    try {
      const decoder = new Decoder();
      decoder.add("5");
    } catch (e) {
      expect(e.message).to.match(/Illegal/);
    }
  });

  it("throws an error when receiving too many attachments", () => {
    const decoder = new Decoder({ maxAttachments: 2 });

    expect(() => {
      decoder.add(
        '53-["hello",{"_placeholder":true,"num":0},{"_placeholder":true,"num":1},{"_placeholder":true,"num":2}]',
      );
    }).to.throwException(/^too many attachments$/);
  });

  it("throws an error when receiving too many arguments in EVENT packet", () => {
    const decoder = new Decoder({ maxPayloadElements: 2 });

    expect(() => {
      decoder.add('2["event", "arg1", "arg2", "arg3"]');
    }).to.throwException(/^invalid payload$/);
  });

  it("throws an error when receiving too many arguments in ACK packet", () => {
    const decoder = new Decoder({ maxPayloadElements: 2 });

    expect(() => {
      decoder.add('31["arg1", "arg2", "arg3"]');
    }).to.throwException(/^invalid payload$/);
  });

  it("allows receiving arguments up to the maxPayloadElements limit", () => {
    const decoder = new Decoder({ maxPayloadElements: 3 });

    return new Promise((resolve) => {
      decoder.on("decoded", (packet) => {
        expect(packet.data).to.eql(["event", "arg1", "arg2"]);
        resolve();
      });

      decoder.add('2["event", "arg1", "arg2"]');
    });
  });

  it("allows subclassing the decoder to raise the arguments limit", () => {
    class CustomDecoder extends Decoder {
      constructor() {
        super({ maxPayloadElements: 20 });
      }
    }

    const decoder = new CustomDecoder();

    return new Promise((resolve) => {
      decoder.on("decoded", (packet) => {
        expect(packet.data).to.eql(["event", "arg1", "arg2", "arg3", "arg4"]);
        resolve();
      });

      decoder.add('2["event", "arg1", "arg2", "arg3", "arg4"]');
    });
  });

  describe("default maxPayloadElements limit", () => {
    const hugePayload = (first) => {
      const payload = new Array(490000).fill(0);
      payload[0] = first;
      return JSON.stringify(payload);
    };

    it("rejects an EVENT packet with too many arguments", () => {
      const decoder = new Decoder();

      expect(() => {
        decoder.add("2" + hugePayload("event"));
      }).to.throwException(/^invalid payload$/);
    });

    it("rejects a BINARY_EVENT packet with too many arguments", () => {
      const decoder = new Decoder();

      expect(() => {
        decoder.add("51-" + hugePayload("event"));
      }).to.throwException(/^invalid payload$/);
    });

    it("rejects an ACK packet with too many arguments", () => {
      const decoder = new Decoder();

      expect(() => {
        decoder.add("31" + hugePayload("arg"));
      }).to.throwException(/^invalid payload$/);
    });

    it("rejects a BINARY_ACK packet with too many arguments", () => {
      const decoder = new Decoder();

      expect(() => {
        decoder.add("61-31" + hugePayload("arg"));
      }).to.throwException(/^invalid payload$/);
    });

    it("accepts 100 arguments and rejects 101 arguments", () => {
      const payload = new Array(100).fill(0);
      payload[0] = "event";

      return new Promise((resolve) => {
        const decoder = new Decoder();
        decoder.on("decoded", (packet) => {
          expect(packet.data.length).to.eql(100);

          expect(() => {
            decoder.add("2" + JSON.stringify(payload.concat([0])));
          }).to.throwException(/^invalid payload$/);
          resolve();
        });

        decoder.add("2" + JSON.stringify(payload));
      });
    });

    it("rejects packets with too many arguments in isPacketValid", () => {
      const payload = new Array(101).fill(0);
      payload[0] = "event";

      expect(isPacketValid({ type: 2, nsp: "/", data: payload })).to.eql(false);
      expect(
        isPacketValid({ type: 3, nsp: "/", id: 1, data: payload }),
      ).to.eql(false);
      expect(
        isPacketValid({ type: 2, nsp: "/", data: payload.slice(0, 100) }),
      ).to.eql(true);
    });
  });

  it("decodes with a custom reviver", () => {
    const decoder = new Decoder((key, value) => {
      if (key === "a") {
        return value.toUpperCase();
      } else {
        return value;
      }
    });

    return new Promise((resolve) => {
      decoder.on("decoded", (packet) => {
        expect(packet.data).to.eql(["b", { a: "VAL" }]);
        resolve();
      });

      decoder.add('2["b",{"a":"val"}]');
    });
  });

  it("decodes with a custom reviver (options object)", () => {
    const decoder = new Decoder({
      reviver: (key, value) => {
        if (key === "a") {
          return value.toUpperCase();
        } else {
          return value;
        }
      },
    });

    return new Promise((resolve) => {
      decoder.on("decoded", (packet) => {
        expect(packet.data).to.eql(["b", { a: "VAL" }]);
        resolve();
      });

      decoder.add('2["b",{"a":"val"}]');
    });
  });

  it("throw an error upon parsing error", () => {
    const isInvalidPayload = (str) =>
      expect(() => new Decoder().add(str)).to.throwException(
        /^invalid payload$/,
      );

    isInvalidPayload('442["some","data"');
    isInvalidPayload('0/admin,"invalid"');
    isInvalidPayload("0[]");
    isInvalidPayload("1/admin,{}");
    isInvalidPayload('2/admin,"invalid');
    isInvalidPayload("2/admin,{}");
    isInvalidPayload('2[{"toString":"foo"}]');
    isInvalidPayload('2[true,"foo"]');
    isInvalidPayload('2[null,"bar"]');
    isInvalidPayload('2["connect"]');
    isInvalidPayload('2["disconnect","123"]');

    const isInvalidAttachmentCount = (str) =>
      expect(() => new Decoder().add(str)).to.throwException(
        /^Illegal attachments$/,
      );

    isInvalidAttachmentCount("5");
    isInvalidAttachmentCount("51");
    isInvalidAttachmentCount("50-");
    isInvalidAttachmentCount("5a-");
    isInvalidAttachmentCount("51.23-");

    expect(() => new Decoder().add("999")).to.throwException(
      /^unknown packet type 9$/,
    );

    expect(() => new Decoder().add(999)).to.throwException(
      /^Unknown type: 999$/,
    );
  });

  it("should resume decoding after calling destroy()", () => {
    return new Promise((resolve) => {
      const decoder = new Decoder();

      decoder.on("decoded", (packet) => {
        expect(packet.data).to.eql(["hello"]);
        resolve();
      });

      decoder.add('51-["hello"]');
      decoder.destroy();
      decoder.add('2["hello"]');
    });
  });

  it("should ensure that a packet is valid", () => {
    expect(
      isPacketValid({
        type: 0,
        nsp: "/",
      }),
    ).to.eql(true);

    expect(
      isPacketValid({
        type: 0,
        nsp: "/admin",
        data: "invalid",
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 0,
        nsp: "/",
        data: [],
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 1,
        nsp: "/admin",
        data: {},
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/admin",
        data: "invalid",
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/admin",
        data: {},
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/",
        data: { toString: "foo" },
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/",
        data: [true, "foo"],
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/",
        data: [null, "bar"],
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/",
        data: ["connect"],
      }),
    ).to.eql(false);

    expect(
      isPacketValid({
        type: 2,
        nsp: "/",
        data: ["disconnect", "123"],
      }),
    ).to.eql(false);
  });
});
