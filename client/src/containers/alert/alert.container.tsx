import { useAlert } from "@/contexts/alert";

import Alert from "./alert";

const AlertContainer = () => {
	const { alert, clearAlert } = useAlert();
	return <Alert message={alert?.message} kind={alert?.kind} clearAlert={clearAlert} />;
};

export default AlertContainer;
