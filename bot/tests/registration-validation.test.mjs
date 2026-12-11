import assert from "node:assert/strict";
import { test } from "node:test";
import { registrationMatches } from "../dist/registration-validation.js";

test("verification checks command and nested option names and types independent of ordering", () => {
  const expected = [
    {
      name: "list",
      type: 1,
      options: [
        { name: "page", type: 4 },
        { name: "source", type: 3 },
      ],
    },
  ];
  assert.equal(
    registrationMatches(expected, [
      {
        id: "123",
        name: "list",
        type: 1,
        options: [
          { name: "source", type: 3 },
          { name: "page", type: 4 },
        ],
      },
    ]),
    true,
  );
  assert.equal(
    registrationMatches(expected, [{ name: "list", type: 1, options: [{ name: "source", type: 3 }] }]),
    false,
  );
  assert.equal(
    registrationMatches(expected, [
      {
        name: "list",
        type: 1,
        options: [
          { name: "source", type: 3 },
          { name: "page", type: 3 },
        ],
      },
    ]),
    false,
  );
  assert.equal(registrationMatches(expected, []), false);
});
