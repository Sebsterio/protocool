import type { Commit } from "@/contexts/alert";
import type { TargetChanges } from "@/data/protocol-edits";
import type { Target } from "@/data/protocol-targets";
import { useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";

import { Button, Fieldset, Heading, Menu, Row, Stack } from "@/components";
import { AskDialog } from "@/containers/modal/components";
import { moveOnEnter } from "@/utils/focus";
import { cleanInput } from "@/utils/text";

import { DescriptionSection, IconPicker, LevelsSection, MetricsSection } from "./components";
import { changedFields, renewRetypedIds } from "./protocol-target-menu.utils";
import type { Level, Metric } from "./protocol-target-menu.utils";

/** Everything a tab can use; each tab's component takes the part it needs. */
interface TabProps {
	name: string;
	handleEditName: (name: string) => void;
	description: string;
	setDescription: (description: string) => void;
	icon: string;
	setIcon: (icon: string) => void;
	/** The icon that the target had when the editor opened. */
	savedIcon: string;
	metrics: Metric[];
	setMetrics: (metrics: Metric[]) => void;
	levels: Level[];
	setLevels: (levels: Level[]) => void;
}

interface Tab {
	route: string;
	title: string;
	render: (props: TabProps) => ReactNode;
}

const tabsList: Tab[] = [
	{
		route: "description",
		title: "Description",
		render: (props) => <DescriptionSection {...props} />,
	},
	{
		route: "icon",
		title: "Icon",
		render: (props) => <IconPicker {...props} />,
	},
	{
		route: "metrics",
		title: "Metrics",
		render: (props) => <MetricsSection {...props} />,
	},
	{
		route: "levels",
		title: "Levels",
		render: (props) => <LevelsSection {...props} />,
	},
];

interface ProtocolTargetMenuProps extends Commit {
	target: Target;
	/** A blank target from Add target, not in the protocol until Save (P-17). */
	isNew: boolean;
	closeModal: () => void;
	/** Sets what Escape, a press outside and Back do. */
	setMenuClose: (close: (() => void) | null) => void;
	addTarget: (target: Target) => Promise<void>;
	updateTarget: (changes: TargetChanges) => Promise<void>;
}

const ProtocolTargetMenu = ({
	target,
	isNew,
	closeModal,
	setMenuClose,
	addTarget,
	updateTarget,
	isPending,
	commit,
}: ProtocolTargetMenuProps) => {
	const [name, setName] = useState(target.name || "");
	const [description, setDescription] = useState(target.description || "");
	const [levels, setLevels] = useState<Level[]>(target.levels || []);
	const [metrics, setMetrics] = useState<Metric[]>(target.metrics || []);
	const [icon, setIcon] = useState(target.icon);

	const [tab, setTab] = useState(tabsList[0]);

	const switchTabs = (_e: MouseEvent, tab: Tab) => {
		setTab(tab);
	};

	// Cancel never asks (A-23)
	const [isAsking, setAsking] = useState(false);
	const edited = { name, description, icon, levels, metrics };
	const isDirty = Object.keys(changedFields(target, edited)).length > 0;
	useLayoutEffect(() => {
		setMenuClose(() => (isDirty ? setAsking(true) : closeModal()));
		return () => setMenuClose(null);
	}, [setMenuClose, closeModal, isDirty]);

	const save = () => {
		// A type change gives the metric a new id (P-27)
		const draft = { ...edited, metrics: renewRetypedIds(target.metrics, metrics) };
		// The rules (P-25 to P-29) are checked against the protocol as it is now, so the save refuses what breaks them
		commit(async () => {
			if (isNew) await addTarget({ ...target, ...draft });
			else await updateTarget(changedFields(target, draft));
			closeModal();
		});
	};

	// Uniqueness is checked at Save (P-25), so a name can grow through another target's name ("arms" to "arms 2")
	const handleEditName = (val: string) => setName(cleanInput(val));

	const isTabActive = (aTab: Tab) => aTab === tab;

	const menuHeader = (
		<Stack>
			<Heading>{isNew ? "Add Target" : "Edit Target"}</Heading>
			<Row>
				{tabsList.map((tab) => (
					<Button
						key={tab.title}
						handler={(e) => switchTabs(e, tab)}
						text={tab.title}
						pressed={isTabActive(tab)}
					/>
				))}
			</Row>
		</Stack>
	);

	const saveButton = useRef<HTMLButtonElement>(null);
	const menuFooter = (
		<Row>
			<Button handler={closeModal} text="Cancel" />
			<Button ref={saveButton} primary handler={save} text="Save" />
		</Row>
	);

	return (
		<>
			<Fieldset disabled={isPending}>
				<Menu header={menuHeader} footer={menuFooter}>
					{/* Main content */}
					<div onKeyDown={(e) => moveOnEnter(e, saveButton.current)}>
						{tab.render({
							name,
							handleEditName,
							description,
							setDescription: (text) => setDescription(cleanInput(text, { multiline: true })),
							icon,
							setIcon,
							savedIcon: target.icon,
							metrics,
							setMetrics,
							levels,
							setLevels,
						})}
					</div>
				</Menu>
			</Fieldset>
			{isAsking && (
				<AskDialog
					title="Save your changes?"
					cancelLabel="Keep editing"
					onCancel={() => setAsking(false)}
					isPending={isPending}
					choices={[
						{
							label: "Save",
							onChoose: () => {
								setAsking(false);
								save();
							},
						},
						{ label: "Discard", onChoose: closeModal },
					]}
				>
					<p>
						{isNew ? "The new target isn't" : `Your changes to ${target.name} aren't`} saved yet.
					</p>
				</AskDialog>
			)}
		</>
	);
};

export default ProtocolTargetMenu;
