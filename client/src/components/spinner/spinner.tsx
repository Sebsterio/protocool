import "./spinner.scss";

export const Spinner = () => (
	<div className="spinner__container" role="status">
		<span className="sr-only">Loading</span>
		<div className="spinner__content"></div>
	</div>
);

export default Spinner;
