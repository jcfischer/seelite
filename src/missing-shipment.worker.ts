import {
	type MissingShipmentInput,
	selectMissingShipment,
} from "./missing-shipment";

self.onmessage = (e: MessageEvent<MissingShipmentInput>) => {
	self.postMessage(selectMissingShipment(e.data));
};
