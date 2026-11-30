/**
 * What the live editor actually shows, and how it relates to the real text.
 *
 * The address of a link ("](https://...)") is hidden when the cursor is not
 * on its line. Hiding it with tiny or transparent text still leaves the
 * characters in the input, and a long address takes room and pushes the rest
 * of the line away. So those characters are simply left out of what the input
 * shows (the "display" text). Everything else (the real Markdown, the limits,
 * the saved file, the toolbar) keeps working on the real text; this file
 * translates between the two:
 *
 *   - buildDisplay: the pieces to draw, the display text, and the map
 *   - toDisplayPos / toRawPos: a cursor position in one text <-> the other
 *   - applyDisplayEdit: an edit made in the display text -> the real text
 *
 * Plain TypeScript (no React, no Expo), so it can be tested on its own.
 */
import { liveSpans, Span } from "./liveStyle";
import type { ParseOptions } from "./markdown";

/** One run of the real text: where it starts, how long it is, and whether the input shows it. */
export type Piece = { raw: number; length: number; shown: boolean };

export type DisplayMap = {
	/** The text the input shows. */
	display: string;
	/** The styled pieces to draw: exactly the pieces that make up `display`. */
	spans: Span[];
	/** Every run of the real text, in order, shown or left out. */
	pieces: Piece[];
	/** Length of the real text. */
	rawLength: number;
};

/** The hidden "](address)" end of a link (only on lines the cursor is not on). */
export function isLeftOut(span: Span): boolean {
	return !!span.hidden && span.text.startsWith("](");
}

/** The map for text that is shown as it is (the Markdown view). */
export function identityMap(text: string): DisplayMap {
	return {
		display: text,
		spans: [],
		pieces: text ? [{ raw: 0, length: text.length, shown: true }] : [],
		rawLength: text.length,
	};
}

/** `active` is the range of lines being edited (see liveSpans). */
export function buildDisplay(
	text: string,
	active: [number, number] | null,
	opts: ParseOptions = {},
): DisplayMap {
	const spans: Span[] = [];
	const pieces: Piece[] = [];
	let display = "";
	let raw = 0;
	for (const span of liveSpans(text, active, opts)) {
		const length = span.text.length;
		const shown = !isLeftOut(span);
		pieces.push({ raw, length, shown });
		if (shown) {
			spans.push(span);
			display += span.text;
		}
		raw += length;
	}
	return { display, spans, pieces, rawLength: raw };
}

/** A position in the real text -> the same place in the display text. */
export function toDisplayPos(map: DisplayMap, rawPos: number): number {
	let d = 0;
	for (const p of map.pieces) {
		const end = p.raw + p.length;
		if (rawPos >= end) {
			if (p.shown) d += p.length;
			continue;
		}
		if (rawPos > p.raw && p.shown) d += rawPos - p.raw;
		break;
	}
	return d;
}

/**
 * A position in the display text -> the real text. It lands right after the
 * character before it, so the cursor at the end of a link's text goes in
 * front of the hidden address, never behind it.
 */
export function toRawPos(map: DisplayMap, displayPos: number): number {
	if (displayPos <= 0) return 0;
	let d = 0;
	for (const p of map.pieces) {
		if (!p.shown) continue;
		if (displayPos <= d + p.length) return p.raw + (displayPos - d);
		d += p.length;
	}
	return map.rawLength;
}

/** Where character number `index` of the display text sits in the real text. */
function rawOfChar(map: DisplayMap, index: number): number {
	let d = 0;
	for (const p of map.pieces) {
		if (!p.shown) continue;
		if (index < d + p.length) return p.raw + (index - d);
		d += p.length;
	}
	return map.rawLength;
}

/**
 * The input reported that its text went from `map.display` to `nextDisplay`.
 * Returns the real text with the same edit made in it. What was typed or
 * pasted goes in, what was deleted goes out, and the hidden addresses stay
 * where they are unless the deletion covers them.
 */
export function applyDisplayEdit(
	map: DisplayMap,
	rawText: string,
	nextDisplay: string,
): string {
	const prev = map.display;
	if (nextDisplay === prev) return rawText;
	if (rawText.length !== map.rawLength) return nextDisplay; // map out of date: nothing better to do

	// What changed is what lies between the common start and the common end.
	let a = 0;
	while (
		a < prev.length &&
		a < nextDisplay.length &&
		prev[a] === nextDisplay[a]
	)
		a++;
	let b = 0;
	while (
		b < prev.length - a &&
		b < nextDisplay.length - a &&
		prev[prev.length - 1 - b] === nextDisplay[nextDisplay.length - 1 - b]
	)
		b++;
	const removedFrom = a;
	const removedTo = prev.length - b;
	const inserted = nextDisplay.slice(a, nextDisplay.length - b);

	let start: number;
	let end: number;
	if (removedTo > removedFrom) {
		start = rawOfChar(map, removedFrom);
		end = rawOfChar(map, removedTo - 1) + 1;
	} else {
		start = end = toRawPos(map, removedFrom);
	}
	// A link whose text is deleted from its "[" on takes its hidden address
	// along. (Deleting only the end of its text leaves the link alone.)
	if (removedTo > removedFrom) {
		for (const p of map.pieces) {
			if (p.shown || p.raw !== end) continue;
			const open = openingBracket(rawText, p.raw);
			if (open !== -1 && start <= open) end = p.raw + p.length;
		}
	}
	return rawText.slice(0, start) + inserted + rawText.slice(end);
}

/** The "[" that the "]" at `closeAt` closes, or -1. Starts looking just before `closeAt`. */
function openingBracket(text: string, closeAt: number): number {
	let depth = 0;
	for (let i = closeAt - 1; i >= 0; i--) {
		if (text[i] === "]") depth++;
		else if (text[i] === "[") {
			if (depth === 0) return i;
			depth--;
		}
	}
	return -1;
}
