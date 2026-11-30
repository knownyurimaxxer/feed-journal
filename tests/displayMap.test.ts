import { describe, expect, it } from "vitest";
import {
	applyDisplayEdit,
	buildDisplay,
	identityMap,
	toDisplayPos,
	toRawPos,
} from "../src/utils/displayMap";

const ADDRESS =
	"https://www.etsy.com/es/listing/123456789/marcador?ref=abc&x=" +
	"y".repeat(120);
const DOC = [
	"Cosas que comprar",
	`- [ ] [Marcador Etsy](${ADDRESS}).`,
	"plain line",
	`a **bold** [one](https://a.com) and [two](https://b.org)!`,
	"last",
].join("\n");

describe("buildDisplay", () => {
	it("leaves the address of a link out when the cursor is elsewhere", () => {
		const m = buildDisplay("a [b](https://c.com) d", null);
		expect(m.display).toBe("a [b d");
		expect(m.rawLength).toBe("a [b](https://c.com) d".length);
	});

	it("keeps everything on the line being edited", () => {
		const text = "a [b](https://c.com) d";
		expect(buildDisplay(text, [0, 0]).display).toBe(text);
	});

	it("only leaves out link addresses, not other syntax", () => {
		const m = buildDisplay("**x** [y](https://c.com)", null);
		expect(m.display).toBe("**x** [y");
	});

	it("is the text itself when there is no link", () => {
		expect(buildDisplay("**x** y", null).display).toBe("**x** y");
		expect(buildDisplay("", null).display).toBe("");
	});

	it("draws exactly the pieces that make up the display text", () => {
		const m = buildDisplay(DOC, [0, 0], { obsidian: true });
		expect(m.spans.map((s) => s.text).join("")).toBe(m.display);
	});

	it("the pieces cover the real text with no gaps", () => {
		const m = buildDisplay(DOC, [2, 2]);
		let at = 0;
		for (const p of m.pieces) {
			expect(p.raw).toBe(at);
			at += p.length;
		}
		expect(at).toBe(DOC.length);
	});

	it("a long address takes no room", () => {
		const m = buildDisplay(DOC, [0, 0], { obsidian: true });
		expect(m.display.length).toBeLessThan(DOC.length - ADDRESS.length + 1);
	});
});

describe("cursor positions", () => {
	const m = buildDisplay(DOC, [0, 0], { obsidian: true });

	it("round trips on every position that is shown", () => {
		for (let d = 0; d <= m.display.length; d++) {
			expect(toDisplayPos(m, toRawPos(m, d))).toBe(d);
		}
	});

	it("a position behind a hidden address is the same place in the display", () => {
		const start = DOC.indexOf("](" + ADDRESS);
		const after = start + ADDRESS.length + 3;
		expect(toDisplayPos(m, start)).toBe(toDisplayPos(m, after));
		expect(toDisplayPos(m, start + 5)).toBe(toDisplayPos(m, start));
	});

	it("the end of a link's text maps in front of its hidden address", () => {
		const start = DOC.indexOf("](" + ADDRESS);
		expect(toRawPos(m, toDisplayPos(m, start))).toBe(start);
	});

	it("start and end of the text", () => {
		expect(toRawPos(m, 0)).toBe(0);
		expect(toRawPos(m, m.display.length)).toBe(DOC.length);
		expect(toDisplayPos(m, 0)).toBe(0);
		expect(toDisplayPos(m, DOC.length)).toBe(m.display.length);
	});

	it("a tap on the next line maps to the real position", () => {
		const m2 = buildDisplay(DOC, [0, 0], { obsidian: true });
		const d = m2.display.indexOf("plain line");
		expect(toRawPos(m2, d)).toBe(DOC.indexOf("plain line"));
	});
});

describe("applyDisplayEdit", () => {
	const m = buildDisplay(DOC, [0, 0], { obsidian: true });
	const edit = (next: string) => applyDisplayEdit(m, DOC, next);

	it("no change, no change", () => {
		expect(edit(m.display)).toBe(DOC);
	});

	it("typing on the first line (before every hidden address)", () => {
		const next = m.display.replace("Cosas", "XCosas");
		expect(edit(next)).toBe(DOC.replace("Cosas", "XCosas"));
	});

	it("typing after hidden addresses keeps them", () => {
		const next = m.display.replace("last", "lasting");
		expect(edit(next)).toBe(DOC.replace("last", "lasting"));
	});

	it("deleting a character after hidden addresses keeps them", () => {
		const next = m.display.replace("plain line", "plain lin");
		expect(edit(next)).toBe(DOC.replace("plain line", "plain lin"));
	});

	it("typing at the end of a link's text goes inside the link text", () => {
		const m1 = buildDisplay("a [b](https://c.com) d", null);
		const next = "a [bX d";
		expect(applyDisplayEdit(m1, "a [b](https://c.com) d", next)).toBe(
			"a [bX](https://c.com) d",
		);
	});

	it("deleting the line break after a link keeps the address", () => {
		const text = "x [b](https://c.com)\ny";
		const m1 = buildDisplay(text, [1, 1]);
		expect(m1.display).toBe("x [b\ny");
		expect(applyDisplayEdit(m1, text, "x [by")).toBe(
			"x [b](https://c.com)y",
		);
	});

	it("deleting a whole span of text takes the addresses inside it along", () => {
		const text = "q [b](https://c.com) w [d](https://e.com) z";
		const m1 = buildDisplay(text, null);
		expect(m1.display).toBe("q [b w [d z");
		expect(applyDisplayEdit(m1, text, "q  z")).toBe("q  z");
	});

	it("pasting several lines", () => {
		const next = m.display.replace("plain line", "plain line\nnew\nlines");
		expect(edit(next)).toBe(
			DOC.replace("plain line", "plain line\nnew\nlines"),
		);
	});

	it("replacing a selection", () => {
		const next = m.display.replace("plain", "simple");
		expect(edit(next)).toBe(DOC.replace("plain", "simple"));
	});

	it("falls back to the typed text if the map is out of date", () => {
		expect(applyDisplayEdit(m, "short", "other")).toBe("other");
	});
});

describe("edits keep the display consistent (random)", () => {
	// A tiny deterministic random generator, so a failure can be repeated.
	let seed = 12345;
	const rnd = (n: number) => {
		seed = (seed * 1664525 + 1013904223) % 4294967296;
		return Math.floor((seed / 4294967296) * n);
	};
	const WORDS = [
		"a",
		"bb",
		"[x](https://q.com/p?a=b&c=d)",
		"**b**",
		"- [ ] t",
		"~~s~~",
	];
	const makeDoc = () => {
		const lines: string[] = [];
		for (let i = 0, n = 1 + rnd(6); i < n; i++) {
			const parts: string[] = [];
			for (let j = 0, k = 1 + rnd(5); j < k; j++)
				parts.push(WORDS[rnd(WORDS.length)]);
			lines.push(parts.join(" "));
		}
		return lines.join("\n");
	};

	it("typing and deleting a character on the active line", () => {
		for (let run = 0; run < 400; run++) {
			const doc = makeDoc();
			const lineCount = doc.split("\n").length;
			const line = rnd(lineCount);
			const active: [number, number] = [line, line];
			const m = buildDisplay(doc, active);
			// Display range of the active line.
			const before =
				m.display.split("\n").slice(0, line).join("\n").length +
				(line ? 1 : 0);
			const len = m.display.split("\n")[line].length;
			const at = before + rnd(len + 1);

			// Insert a character.
			const typed = m.display.slice(0, at) + "Z" + m.display.slice(at);
			const rawTyped = applyDisplayEdit(m, doc, typed);
			expect(buildDisplay(rawTyped, active).display).toBe(typed);
			expect(rawTyped.length).toBe(doc.length + 1);

			// Delete the character before the cursor (when there is one on this line).
			if (at > before) {
				const gone = m.display.slice(0, at - 1) + m.display.slice(at);
				const rawGone = applyDisplayEdit(m, doc, gone);
				expect(buildDisplay(rawGone, active).display).toBe(gone);
				expect(rawGone.length).toBe(doc.length - 1);
			}
		}
	});

	it("every hidden address survives typing at the start of the active line", () => {
		for (let run = 0; run < 400; run++) {
			const doc = makeDoc();
			const line = rnd(doc.split("\n").length);
			const m = buildDisplay(doc, [line, line]);
			const at =
				m.display.split("\n").slice(0, line).join("\n").length +
				(line ? 1 : 0);
			const typed = m.display.slice(0, at) + "Z" + m.display.slice(at);
			const rawTyped = applyDisplayEdit(m, doc, typed);
			const count = (t: string) => t.split("](").length;
			expect(count(rawTyped)).toBe(count(doc));
			expect(buildDisplay(rawTyped, [line, line]).display).toBe(typed);
		}
	});
});

describe("identityMap", () => {
	it("shows the text as it is", () => {
		const m = identityMap("abc");
		expect(m.display).toBe("abc");
		expect(toRawPos(m, 2)).toBe(2);
		expect(toDisplayPos(m, 2)).toBe(2);
		expect(applyDisplayEdit(m, "abc", "abXc")).toBe("abXc");
		expect(identityMap("").pieces).toEqual([]);
	});
});
