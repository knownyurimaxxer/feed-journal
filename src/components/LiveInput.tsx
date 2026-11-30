import {
	ComponentRef,
	RefObject,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Platform, StyleSheet, Text, TextInput } from "react-native";
import { useObsidian } from "../theme/ObsidianContext";
import { useTheme } from "../theme/ThemeContext";
import { Selection, Theme } from "../types";
import { linkColor } from "../utils/format";
import {
	applyDisplayEdit,
	buildDisplay,
	DisplayMap,
	identityMap,
	toDisplayPos,
	toRawPos,
} from "../utils/displayMap";
import { activeLineRange, Span } from "../utils/liveStyle";

type Props = {
	inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
	value: string;
	/** Raw mode: plain monospace Markdown, no live styling. */
	raw: boolean;
	/** Not used: what is shown follows the cursor (see below). */
	focused?: boolean;
	selection: Selection;
	forcedSelection: Selection | undefined;
	placeholder: string;
	onChangeText: (v: string) => void;
	onSelectionChange: (sel: Selection) => void;
	onFocus: () => void;
	onBlur: () => void;
};

/** After the text under the cursor changes, native cursor events of the old text are ignored for this long (ms). */
const GUARD_MS = 300;

/**
 * A text input that shows the Markdown formatted while you type.
 * The styling is applied by giving the input styled <Text> children (see
 * utils/liveStyle.ts). The address of a link is left out of what the input
 * shows while the cursor is not on that line (see utils/displayMap.ts), so
 * everything this component receives and reports (text, cursor, edits) is
 * in terms of the REAL Markdown; it translates at the input's edge.
 */
export default function LiveInput({
	inputRef,
	value,
	raw,
	selection,
	forcedSelection,
	placeholder,
	onChangeText,
	onSelectionChange,
	onFocus,
	onBlur,
}: Props) {
	const theme = useTheme();
	const st = useMemo(() => makeStyles(theme), [theme]);
	const { enabled: obsidian } = useObsidian();

	// Lines being edited keep their syntax visible. This follows the cursor
	// (not whether the input has focus): a focus event can arrive before the
	// cursor position it belongs to, and the display would change under it.
	const [first, last] = activeLineRange(value, selection);
	const map = useMemo<DisplayMap>(
		() =>
			raw
				? identityMap(value)
				: buildDisplay(value, [first, last], { obsidian }),
		[value, raw, first, last, obsidian],
	);
	const children = useMemo(() => {
		if (raw) return value ? <Text style={st.raw}>{value}</Text> : null;
		return map.spans.map((span, i) => (
			<Text key={i} style={spanStyle(span, st)}>
				{span.text}
			</Text>
		));
	}, [map, raw, value, st]);

	// Handlers read the newest values through refs (they can fire before a re-render).
	const mapRef = useRef(map);
	mapRef.current = map;
	const valueRef = useRef(value);
	valueRef.current = value;
	const selectionRef = useRef(selection);
	selectionRef.current = selection;

	// When what the input shows changes without the user typing (the cursor
	// went to another line, a toolbar action, Markdown view on/off) the cursor
	// has to be set again, because its place in the new display text is not
	// the same number. `push` is that cursor; `guard` makes the input ignore
	// the cursor events of the old text until it has settled.
	const [push, setPush] = useState<Selection | undefined>();
	const pushRef = useRef(push);
	pushRef.current = push;
	const guard = useRef<{ sel: Selection; until: number } | null>(null);
	const previous = useRef({ first, last, raw, forcedSelection });
	const clearPush = () => {
		if (pushRef.current) {
			pushRef.current = undefined;
			setPush(undefined);
		}
	};

	useLayoutEffect(() => {
		const before = previous.current;
		previous.current = { first, last, raw, forcedSelection };
		const moved =
			before.first !== first ||
			before.last !== last ||
			before.raw !== raw;
		const forcedNew =
			forcedSelection !== undefined &&
			forcedSelection !== before.forcedSelection;
		if (!moved && !forcedNew) return;
		const m = mapRef.current;
		const target = {
			start: toDisplayPos(m, selectionRef.current.start),
			end: toDisplayPos(m, selectionRef.current.end),
		};
		guard.current = { sel: target, until: Date.now() + GUARD_MS };
		pushRef.current = target;
		setPush(target);
	}, [first, last, raw, forcedSelection]);

	const handleChangeText = (text: string) => {
		clearPush();
		onChangeText(
			raw
				? text
				: applyDisplayEdit(mapRef.current, valueRef.current, text),
		);
	};

	const handleSelectionChange = (sel: Selection) => {
		const g = guard.current;
		if (g) {
			if (sel.start === g.sel.start && sel.end === g.sel.end)
				guard.current = null;
			else if (Date.now() < g.until)
				return; // the old text's cursor, not the user's
			else guard.current = null;
		}
		clearPush();
		const m = mapRef.current;
		onSelectionChange({
			start: toRawPos(m, sel.start),
			end: toRawPos(m, sel.end),
		});
	};

	return (
		<TextInput
			ref={inputRef}
			style={st.input}
			multiline
			scrollEnabled={false}
			autoFocus
			textAlignVertical="top"
			placeholder={placeholder}
			placeholderTextColor={theme.text + "77"}
			selection={push}
			onChangeText={handleChangeText}
			onSelectionChange={(e) =>
				handleSelectionChange(e.nativeEvent.selection)
			}
			onFocus={onFocus}
			onBlur={onBlur}
		>
			{children}
		</TextInput>
	);
}

type Styles = ReturnType<typeof makeStyles>;

const HEADING_SIZES = [26, 24, 21, 19, 18];

function spanStyle(span: Span, st: Styles) {
	if (span.hidden) return st.hidden;
	const out: object[] = [];
	if (span.block) out.push(st.block);
	if (span.heading) {
		out.push(st.heading, {
			fontSize: HEADING_SIZES[Math.min(span.heading, 5) - 1],
		});
	}
	if (span.bold) out.push(st.bold);
	if (span.italic) out.push(st.italic);
	if (span.strike) out.push(st.strike);
	if (span.code) out.push(st.code);
	if (span.link) out.push(st.link);
	if (span.quote) out.push(st.quote);
	if (span.marker) out.push(st.marker);
	if (span.task) out.push(st.taskBox);
	if (span.image) out.push(st.imageChip);
	if (span.done) out.push(st.done);
	if (span.dim) out.push(st.dim);
	return out;
}

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

const makeStyles = (t: Theme) =>
	StyleSheet.create({
		input: {
			color: t.text,
			fontSize: 18,
			minHeight: 160,
			paddingVertical: 6,
		},
		raw: { fontFamily: MONO, fontSize: 16, color: t.text },
		// Short syntax characters (**, ~~, [ ...) on lines you are not editing.
		// Not "transparent" (exactly 0): on Android that counts as "no color
		// set", so they would show up. Alpha 1/255 can't be seen.
		hidden: { fontSize: 1, color: "#00000001" },
		dim: { color: t.text + "55" },
		heading: { fontWeight: "700" },
		bold: { fontWeight: "700" },
		italic: { fontStyle: "italic" },
		strike: { textDecorationLine: "line-through" },
		code: { fontFamily: MONO, backgroundColor: t.text + "18" },
		link: { color: linkColor(t), textDecorationLine: "underline" },
		block: {
			fontFamily: MONO,
			fontSize: 15,
			backgroundColor: t.text + "14",
		},
		quote: { color: t.text + "CC" },
		marker: { color: t.accent, fontWeight: "700" },
		taskBox: { fontFamily: MONO },
		imageChip: { fontFamily: MONO, fontSize: 15, fontWeight: "400" },
		done: { textDecorationLine: "line-through", color: t.text + "88" },
	});
