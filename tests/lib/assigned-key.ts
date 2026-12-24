import {
	type CommandId,
	DEFAULT_BINDINGS,
	type Layout,
	rebind,
} from "../../src/commands";

/** A layout in which the player gave a key to a command that ships without one. */
export const assignedKey = (
	command: CommandId,
	key: string,
	layout: Layout = DEFAULT_BINDINGS,
): Layout => rebind(layout, command, { kind: "unbound" }, { kind: "key", key });
