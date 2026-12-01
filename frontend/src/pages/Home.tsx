import { Link } from "react-router-dom";

export function Home() {
  return (
    <div className="home">
      <h1>Pay for work without trusting a stranger</h1>
      <p className="lead">
        Lock the payment in a smart contract. The receiver gets paid when you approve the work — or automatically if you go
        silent after they deliver. If something goes wrong, a neutral arbiter decides.
      </p>
      <div className="row">
        <Link className="btn" to="/escrows/new">
          Create an escrow
        </Link>
        <Link className="btn btn-ghost" to="/escrows">
          View my escrows
        </Link>
      </div>
      <ol className="steps">
        <li>
          <strong>Lock</strong> ETH or USDC for the receiver, with a delivery deadline.
        </li>
        <li>
          <strong>Deliver</strong> — the receiver marks the work done; you get a review window.
        </li>
        <li>
          <strong>Release</strong> the payment, or open a dispute. No delivery by the deadline? Take a refund.
        </li>
      </ol>
      <p className="muted">
        Students and parents: the <Link to="/campus">campus wallet</Link> handles allowances and canteen payments.
      </p>
    </div>
  );
}
