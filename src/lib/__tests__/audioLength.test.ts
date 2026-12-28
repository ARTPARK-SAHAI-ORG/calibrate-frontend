import { audioLengthText } from "../audioLength";

describe("audioLengthText", () => {
  it.each([
    [1, "1 second"],
    [45, "45 seconds"],
    [59.6, "1 minute"],
    [60, "1 minute"],
    [600, "10 minutes"],
    [725, "12 minutes"],
  ])("writes %s seconds as %s", (seconds, text) => {
    expect(audioLengthText(seconds)).toBe(text);
  });
});
