import { NavLink } from "react-router";

import { APP_VERSION } from "@/utils/version";

import "./header.scss";

/** An entry of the nav bar. */
export interface NavRoute {
	path: string;
	name: string;
	icon: string;
}

const Header = ({ routes }: { routes: NavRoute[] }) => {
	return (
		<header className="header">
			<div className="header__wrap">
				<div className="header__logo">
					Protocool
					<span className="header__version">{APP_VERSION}</span>
				</div>
				<nav className="header__nav">
					{routes.map(({ path, icon, name }) => (
						<NavLink className="nav-link" to={path} key={path} end={path === "/"}>
							<img className="nav-link__icon" src={icon} alt="" />
							<span className="nav-link__text">{name}</span>
						</NavLink>
					))}
				</nav>
			</div>
		</header>
	);
};

export default Header;
