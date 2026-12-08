import { parseByteRange } from "../../src/utils/byteRange";

test.each([
  ["bytes=0-0", { start: 0, end: 0 }],
  ["bytes=2-", { start: 2, end: 9 }],
  ["bytes=2-99", { start: 2, end: 9 }],
  ["bytes=-3", { start: 7, end: 9 }],
  ["bytes=-30", { start: 0, end: 9 }],
])("parses %s", (range, expected) => {
  expect(parseByteRange(range, 10)).toEqual(expected);
});

test.each([
  "bytes=-0",
  "bytes=10-",
  "bytes=4-3",
  "bytes=0-1,3-4",
  "bytes=abc-2",
  "bytes=-",
  "junk=1-2",
  "bytes=9007199254740992-",
])("rejects %s", (range) => {
  expect(parseByteRange(range, 10)).toBeUndefined();
});
