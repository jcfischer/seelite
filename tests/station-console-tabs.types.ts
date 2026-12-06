import type { ConsoleView } from "../src/state-gallery";
import type { StationConsoleTab } from "../src/station-console";

// The Board belongs to the normal cockpit, not the Market/Equipment gallery.
const liveBoard: StationConsoleTab = "Board";
// @ts-expect-error The gallery has no Board renderer.
const galleryBoard: ConsoleView["tab"] = liveBoard;

// The Shipyard tab is the live console's too (#583).
const liveShipyard: StationConsoleTab = "Shipyard";
// @ts-expect-error The gallery has no Shipyard renderer.
const galleryShipyard: ConsoleView["tab"] = liveShipyard;
