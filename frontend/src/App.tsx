import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { RequireWalletSession } from "./components/Wallet";
import { Home } from "./pages/Home";
import { EscrowList } from "./pages/EscrowList";
import { CreateEscrow } from "./pages/CreateEscrow";
import { EscrowDetail } from "./pages/EscrowDetail";
import { Campus } from "./pages/Campus";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="escrows" element={<RequireWalletSession><EscrowList /></RequireWalletSession>} />
        <Route path="escrows/new" element={<RequireWalletSession><CreateEscrow /></RequireWalletSession>} />
        <Route path="escrows/:id" element={<RequireWalletSession><EscrowDetail /></RequireWalletSession>} />
        <Route path="campus" element={<Campus />} />
        <Route path="*" element={<p>Page not found.</p>} />
      </Route>
    </Routes>
  );
}
