import { useModal } from "@/contexts/modal";

import Entry from "./entry";
import type { EntryProps } from "./entry";

const EntryContainer = (props: Omit<EntryProps, "openCell" | "isPickingDate">) => {
	const { openCell, isPickingDate } = useModal();
	return <Entry {...props} openCell={openCell} isPickingDate={isPickingDate} />;
};

export default EntryContainer;
