import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildLetheInstructions } from "../lib/lethe/persona.ts";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the Lethe seal is a bespoke river mark rather than a stock icon", async () => {
  const source = await readSource("../components/lethe-mark.tsx");

  assert.match(source, /className="lethe-mark__river"/);
  assert.match(source, /className="lethe-mark__source"/);
  assert.doesNotMatch(source, /@phosphor-icons|DropHalf|WaveSine/);
});

test("Lethe's presence has four meaningful states and names the privacy gesture", async () => {
  const source = await readSource("../components/lethe-app.tsx");

  assert.match(
    source,
    /type LethePresenceState = "withdrawn" \| "listening" \| "pondering" \| "settling";/,
  );
  assert.match(source, /data-lethe-presence=\{lethePresenceState\}/);
  assert.match(source, /Lethe looks away/);
  assert.match(source, /Lethe is listening/);
  assert.match(source, /Lethe is considering/);
  assert.match(source, /The water settles/);
  assert.match(source, /While you write, Lethe turns away\./);
});

test("Recall is the user-facing name for remembered context", async () => {
  const source = await readSource("../components/lethe-app.tsx");

  assert.match(source, /<span>Recall<\/span>/);
  assert.match(source, /What Lethe can recall/);
  assert.match(source, /Open recall with/);
  assert.doesNotMatch(source, /<span>Brain<\/span>/);
  assert.doesNotMatch(source, /aria-label=\{?`?Open brain/i);
});

test("the persona carries a recognizable Lethe lexical fingerprint", () => {
  const recommend = buildLetheInstructions(
    { kind: "recommend" },
    "Return the required fields.",
  );
  const reflection = buildLetheInstructions(
    { kind: "journal_reflection" },
    "Return the required fields.",
  );

  assert.match(recommend, /recognizably Lethe through discernment, not costume/i);
  assert.match(recommend, /notice, keep, set aside, test, return, and choose/i);
  assert.match(recommend, /Avoid generic therapy or coaching filler/i);
  assert.match(recommend, /"Keep X; loosen Y\."/);
  assert.match(recommend, /Never force this cadence or use it more than once/i);
  assert.match(recommend, /specific sentence-case title/i);
  assert.match(recommend, /Put the actual recommendation first/i);
  assert.match(recommend, /each next step begin with a verb/i);
  assert.match(reflection, /Keep the next step under 25 words and make it reversible/i);
});

test("identity colors use semantic action and focus tokens", async () => {
  const css = await readSource("../app/globals.css");

  assert.match(css, /--action-bg:\s*#[0-9a-f]{6};/i);
  assert.match(css, /--action-fg:\s*#[0-9a-f]{6};/i);
  assert.match(css, /--focus-ring:\s*#[0-9a-f]{6};/i);
  assert.match(css, /outline:\s*2px solid var\(--focus-ring\)/);
  assert.match(css, /color:\s*var\(--action-fg\);\s*background:\s*var\(--action-bg\);/);

  assert.ok(
    [...css.matchAll(/--action-bg:/g)].length >= 2,
    "light and dark color schemes should both define the action background",
  );
  assert.ok(
    [...css.matchAll(/--action-fg:/g)].length >= 2,
    "light and dark color schemes should both define the action foreground",
  );
});

test("reduced-motion mode keeps presence state legible without animated transitions", async () => {
  const css = await readSource("../app/globals.css");
  const marker = "@media (prefers-reduced-motion: reduce)";
  const start = css.lastIndexOf(marker);
  assert.notEqual(start, -1);

  const after = css.indexOf("\n@media ", start + marker.length);
  const reducedMotion = css.slice(start, after === -1 ? undefined : after);

  assert.match(reducedMotion, /\.lethe-presence__pose/);
  assert.match(reducedMotion, /\.lethe-presence__mist/);
  assert.match(reducedMotion, /\.lethe-presence__aura/);
  assert.match(reducedMotion, /\.lethe-presence__current/);
  assert.match(reducedMotion, /\.capture-presence > span/);
  assert.match(reducedMotion, /data-lethe-presence="listening"/);
  assert.match(reducedMotion, /data-lethe-presence="pondering"/);
  assert.match(reducedMotion, /data-lethe-presence="settling"/);
  assert.match(reducedMotion, /animation:\s*none !important/);
  assert.match(reducedMotion, /transition:\s*none !important/);
});
