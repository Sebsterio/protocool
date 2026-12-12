import { NavLink } from "react-router";

import "./header.scss";

/** An entry of the nav bar. */
export interface NavRoute {
	path: string;
	name: string;
	inNavBar: boolean;
	icon: string;
}

const Header = ({ routes }: { routes: NavRoute[] }) => {
	return (
		<header className="header">
			<div className="header__wrap">
				<div className="header__logo">flX</div>
				<nav className="header__nav">
					{routes
						.filter((route) => route.inNavBar)
						.map(({ path, icon, name }) => (
							<NavLink className="nav-link" to={path} key={path} end={path === "/"}>
								<img className="nav-link__icon" src={icon} alt={name} />
								<span className="nav-link__text">{name}</span>
							</NavLink>
							// add label; hidden except when navLink active
						))}
					{/* desktop only */}
				</nav>
			</div>
		</header>
	);
};

export default Header;
