import { describe, expect, it } from "vitest";
import { genderOf, pickVoice } from "./pickVoice";

const mac = [
  { name: "Daniel", lang: "en-GB" }, { name: "Samantha", lang: "en-US" }, { name: "Alex", lang: "en-US" },
  { name: "Thomas", lang: "fr-FR" }, { name: "Karen", lang: "en-AU" },
];
const edge = [
  { name: "Microsoft David - English (United States)", lang: "en-US" },
  { name: "Microsoft Aria Online (Natural) - English (United States)", lang: "en-US" },
  { name: "Microsoft Guy Online (Natural) - English (United States)", lang: "en-US" },
  { name: "Microsoft Zira - English (United States)", lang: "en-US" },
];
const chrome = [{ name: "Google US English", lang: "en-US" }, { name: "Google UK English Male", lang: "en-GB" }, { name: "Google UK English Female", lang: "en-GB" }];

describe("genderOf", () => {
  it("reads the gender from common voice names", () => {
    expect(genderOf("Samantha")).toBe("female");
    expect(genderOf("Daniel")).toBe("male");
    expect(genderOf("Google UK English Female")).toBe("female");
    expect(genderOf("Google UK English Male")).toBe("male");
    expect(genderOf("Microsoft Guy Online (Natural) - English (United States)")).toBe("male");
    expect(genderOf("Microsoft Aria Online (Natural) - English (United States)")).toBe("female");
    expect(genderOf("Some Robot")).toBeNull();
  });
});

describe("pickVoice", () => {
  it("gives Leena a woman's voice and Shawn a man's (the owner's run: the first match was Daniel)", () => {
    expect(pickVoice(mac, "female")?.name).toBe("Samantha");
    expect(["Daniel", "Alex"]).toContain(pickVoice(mac, "male")?.name);
  });
  it("prefers the natural voices", () => {
    expect(pickVoice(edge, "female")?.name).toMatch(/Aria/);
    expect(pickVoice(edge, "male")?.name).toMatch(/Guy/);
    expect(pickVoice(chrome, "male")?.name).toBe("Google UK English Male");
    expect(pickVoice(chrome, "female")?.name).toMatch(/Google (US English|UK English Female)/);
  });
  it("falls back to any English voice, and null with none", () => {
    expect(pickVoice([{ name: "Robot", lang: "en-US" }], "male")?.name).toBe("Robot");
    expect(pickVoice([{ name: "Thomas", lang: "fr-FR" }], "male")).toBeNull();
  });
});
