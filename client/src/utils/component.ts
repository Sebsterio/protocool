/*****************************************************
 * Generate HTML attributes from React props if condition is met
 *
 * @param props - React Component props object
 * @param items - array of items to convert:
 *   item: [
 *     name (String)    - both HTML attribute name and prop variable name
 *     condition (Bool) - item ignored if false (default: true)
 *     modifier (Func)  - modifies the attribute value (optional)
 *   ]
 * @returns - object that maps attributes to values of props with matching name
 *
 *****************************************************/

/** Turns a prop's value into the attribute value; it receives the (defined) value of one of P's props. */
type AttributeModifier<P> = (value: NonNullable<P[keyof P & string]> | null) => unknown;

/** An attribute to copy from props: its name, or [name, condition = true, modifier]. */
export type AttributeItem<P> =
	| (keyof P & string)
	| [name: keyof P & string, condition?: boolean, modifier?: AttributeModifier<P>];

export const getAttributesFromProps = <P extends object>(
	props: P,
	items: AttributeItem<P>[]
): Record<string, unknown> => {
	const attributes: Record<string, unknown> = {};

	items.forEach((item) => {
		let attrName: keyof P & string;
		let condition: boolean | undefined;
		let modifier: AttributeModifier<P> | undefined;

		if (Array.isArray(item)) {
			[attrName, condition = true, modifier] = item;
		} else {
			attrName = item;
			condition = true;
		}

		const attrVal = props[attrName];
		if (attrVal === undefined || !condition) return;

		attributes[attrName] = modifier ? modifier(attrVal) : attrVal;
	});

	return attributes;
};

/*****************************************************
 *  Generate classNames from React props
 *
 * @param classes - initial HTML class attribute (String); must contain at least one className, i.e. base class
 * @param props   - React Component props object
 * @param items   - array of strings to convert into an HTML class if a props with a matching name exists
 *
 * Eeach item is converted as ' baseClass[0]--item', e.g:
 *   input:  'button button--blue', props, ['wide', 'secondary']
 *   output: 'button button--blue button--wide button--secondary'
 *
 * If item is an array, item[0] = propName, item[1] = option
 * Options:
 *   'value-only'     - returns the value of the prop instead of its name
 *   'name-and-value' - returns both as 'propName-propValue', e.g:
 *     input:  'button', props = {size: 3}, [['size', 'name-and-value']]
 *     output: 'button button--size-3'
 *
 * @returns - HTML class attribute (String): initial classes + new classes
 *
 *****************************************************/

/** A prop to turn into a class: its name, or [name, option]. */
export type ClassItem<P> =
	(keyof P & string) | [name: keyof P & string, option?: "value-only" | "name-and-value"];

export const getClassNamesFromProps = <P extends object>(
	classes: string,
	props: P,
	items: ClassItem<P>[]
): string => {
	const baseClass = classes.split(" ")[0];
	const newClasses = [classes];

	items.forEach((item) => {
		let propName: keyof P & string;
		let option: "value-only" | "name-and-value" | undefined;
		if (Array.isArray(item)) [propName, option] = item;
		else propName = item;

		const propValue = props[propName];
		if (!propValue && propValue !== 0) return;

		let string: unknown;
		if (option === "value-only") string = propValue;
		else if (option === "name-and-value") string = `${propName}-${propValue}`;
		else string = propName;

		newClasses.push(`${baseClass}--${string}`);
	});

	return newClasses.join(" ");
};
