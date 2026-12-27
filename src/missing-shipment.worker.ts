import { chooseShipment } from "./late-departure";
import type { MissingShipmentInput } from "./missing-shipment";

self.onmessage = (e: MessageEvent<MissingShipmentInput>) => {
	self.postMessage(chooseShipment(e.data));
};
