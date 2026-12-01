import { NavLink, Outlet } from "react-router-dom";
import { useEscrowConfig } from "../hooks/useEscrowConfig";
import { WalletButton } from "./Wallet";
import { Notice } from "./ui";

export function Layout() {
  const cfg = useEscrowConfig();
  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand">
          Smart Escrow
        </NavLink>
        <nav>
          <NavLink to="/escrows" end>
            My escrows
          </NavLink>
          <NavLink to="/escrows/new">New escrow</NavLink>
          <NavLink to="/campus">Campus wallet</NavLink>
        </nav>
        <WalletButton />
      </header>
      <main className="content">
        {cfg.isError && (
          <Notice kind="warn">
            The escrow contract isn't available yet ({(cfg.error as Error).message}). Escrow features will work once the backend
            knows the deployed contract.
          </Notice>
        )}
        <Outlet />
      </main>
      <footer className="footer">Pre-audit test version — don't use real funds.</footer>
    </div>
  );
}
