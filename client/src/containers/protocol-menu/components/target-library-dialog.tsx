import { useAppearance } from "@/data/appearance";
import { MAX_TARGETS } from "@/data/protocol-targets";
import type { Target } from "@/data/protocol-targets";
import { TARGET_LIBRARY, searchLibrary, targetFromLibrary } from "@/data/target-library";
import type { LibraryTarget } from "@/data/target-library";
import { useId, useRef, useState } from "react";

import { Button, Fieldset, IconTile, Menu, Row, Text, TextInput } from "@/components";
import { Dialog } from "@/containers/modal/components";

import { getTargetIcon } from "@/assets/icons/target-icons";

import "./target-library-dialog.scss";

const asKey = (name: string) => name.trim().toLowerCase();

interface LibraryItemProps {
	target: LibraryTarget;
	isTicked: boolean;
	/** The protocol has a target of this name already, and names are unique (P-25). */
	isTaken: boolean;
	isDisabled: boolean;
	onToggle: () => void;
}

const LibraryItem = ({ target, isTicked, isTaken, isDisabled, onToggle }: LibraryItemProps) => {
	const { targetIcons } = useAppearance();
	const id = useId();
	return (
		<label className="target-library__item">
			<input
				type="checkbox"
				checked={isTicked}
				disabled={isTaken || isDisabled}
				onChange={onToggle}
				aria-labelledby={`${id}-name`}
				aria-describedby={`${id}-text`}
			/>
			<IconTile icon={getTargetIcon(target.key, targetIcons)} name={target.name} />
			<span>
				<span className="target-library__name" id={`${id}-name`}>
					{target.name}
				</span>
				<span className="target-library__text" id={`${id}-text`}>
					{isTaken ? "Already in this protocol" : target.description}
				</span>
			</span>
		</label>
	);
};

interface TargetLibraryDialogProps {
	/** The protocol's own targets, hidden ones included. */
	targets: Target[];
	isPending: boolean;
	onClose: () => void;
	onCustom: () => void;
	onAdd: (targets: Target[]) => void;
}

/** What Add target opens: ready-made targets to tick, by category, and the way to one of your own (P-17, P-39). */
export const TargetLibraryDialog = ({
	targets,
	isPending,
	onClose,
	onCustom,
	onAdd,
}: TargetLibraryDialogProps) => {
	const titleId = useId();
	const [search, setSearch] = useState("");
	const [category, setCategory] = useState<string | null>(null);
	// In the order they were ticked, which is the order they are added in
	const [ticked, setTicked] = useState<LibraryTarget[]>([]);

	// Another list starts at its top
	const list = useRef<HTMLDivElement>(null);
	const show = (change: () => void) => {
		change();
		if (list.current) list.current.scrollTop = 0;
	};

	const taken = new Set(targets.map(({ name }) => asKey(name)));
	// One that got into the protocol meanwhile (another tab, a sync) can't be added again
	const chosen = ticked.filter(({ name }) => !taken.has(asKey(name)));
	const room = MAX_TARGETS - targets.length - chosen.length;
	const found = searchLibrary(search, category);

	const toggle = (target: LibraryTarget) =>
		setTicked(
			chosen.includes(target) ? chosen.filter((other) => other !== target) : [...chosen, target]
		);

	const header = (
		<>
			<h2 className="heading" id={titleId}>
				Add targets
			</h2>
			<TextInput
				name="search"
				label="Search"
				value={search}
				handler={(text) => show(() => setSearch(text))}
			/>
			<div className="target-library__categories" role="group" aria-label="Category">
				{[null, ...TARGET_LIBRARY.map(({ name }) => name)].map((name) => (
					<Button
						key={name}
						text={name ?? "All"}
						pressed={category === name}
						handler={() => show(() => setCategory(name))}
					/>
				))}
			</div>
		</>
	);

	const footer = (
		<>
			<div role="status">
				{room <= 0 && <Text>A protocol holds at most {MAX_TARGETS} targets.</Text>}
			</div>
			<Row>
				<Button text="Cancel" handler={onClose} />
				{/* It would lose the ticks */}
				<Button text="Custom target" handler={onCustom} disabled={!!chosen.length} />
				<Button
					primary
					text={chosen.length ? `Add ${chosen.length}` : "Add"}
					disabled={!chosen.length || room < 0}
					handler={() => onAdd(chosen.map(targetFromLibrary))}
				/>
			</Row>
		</>
	);

	return (
		<Dialog aria-labelledby={titleId} onClose={onClose} isPending={isPending}>
			<Fieldset disabled={isPending}>
				<div className="target-library">
					<Menu header={header} footer={footer} contentLabel="Ready-made targets" contentRef={list}>
						{found.map(({ name, sections }) => (
							<section key={name} className="target-library__category">
								<h3>{name}</h3>
								{sections.map((section) => (
									<div key={section.name} role="group" aria-label={section.name}>
										{section.name !== name && <h4>{section.name}</h4>}
										<div className="target-library__items">
											{section.targets.map((target) => (
												<LibraryItem
													key={target.key}
													target={target}
													isTicked={chosen.includes(target)}
													isTaken={taken.has(asKey(target.name))}
													isDisabled={room <= 0 && !chosen.includes(target)}
													onToggle={() => toggle(target)}
												/>
											))}
										</div>
									</div>
								))}
							</section>
						))}
						<p role="status">
							{!found.length && "No ready-made target matches. You can make it as a custom target."}
						</p>
					</Menu>
				</div>
			</Fieldset>
		</Dialog>
	);
};
