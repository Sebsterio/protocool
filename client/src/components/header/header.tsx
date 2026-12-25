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
				<div className="header__logo">Protocool</div>
				<nav className="header__nav">
					{routes
						.filter((route) => route.inNavBar)
						.map(({ path, icon, name }) => (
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
