import Link from 'next/link';
import { ArrowRight, ArrowUpRight, FileCheck2, Fingerprint, KeyRound, ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/ui';
import { LandingNav } from '@/components/landing/LandingNav';
import { PlatformTabs } from '@/components/landing/PlatformTabs';
import { SettlementMap } from '@/components/landing/SettlementMap';
import './landing.css';
import './business.css';

const answers = [
  ['Where can my team receive a payment?', 'A recipient opens their claim link and enters a supported wallet address. Stellar pays out in USDC. Base and Solana claims are available when cross-chain settlement is enabled. The claim screen shows the network and applicable fee before confirmation.'],
  ['Can a recipient get paid into a bank account?', 'The testnet workspace supports wallet payouts. Local bank and mobile money payouts are planned. GHS, NGN and USD are currencies for quoting a payment, independent of where the recipient lives.'],
  ['What happens if a payment goes unclaimed?', 'Choose an expiry when issuing a payment. You can cancel before it is claimed. Expired, unclaimed payments can be refunded to the funding wallet, and you can follow their status in the dashboard.'],
  ['Can we pay one contractor outside a payroll run?', 'Yes. Open Cheques to issue a one-off payment with a memo, expiry and individual claim link. The recipient can follow the payment and view their receipt from that link.'],
];

export default function Home() {
  return <div className="landing-root business-site">
    <LandingNav />
    <main>
      <section className="business-hero">
        <div className="business-shell business-split">
          <div><p className="section-label">Cross-border payroll</p>
            <h1>Pay your team<br />across borders.</h1>
            <p className="business-lead">Run payroll for employees and contractors in different countries from one wallet. Review the cost in your currency. Each person claims USDC in their own wallet.</p>
            <div className="business-actions"><Link className="btn-primary" href="/app/payroll">Try testnet payroll <ArrowRight size={17} /></Link><a href="#platform">Explore the workspace ↓</a></div>
          </div>
          <figure className="settlement-figure"><figcaption><span>Settlement routes</span><span>USDC</span></figcaption><SettlementMap /><p>One funding wallet · Three supported networks</p></figure>
        </div>
      </section>

      <section id="how-it-works" className="business-shell business-section">
        <div className="business-heading"><p className="section-label">The pay run</p><h2>Review the whole run.<br />Approve each payment.</h2></div>
        <div className="pay-stages">
          <article><h3>Build your roster</h3><p>Import a CSV or enter recipients by hand. Save a recurring payroll template in this browser with a supported passkey.</p></article>
          <article><h3>Check the numbers</h3><p>Choose GHS, NGN or USD. See the conversion, fees and funding total before signing with your wallet.</p></article>
          <article><h3>Close the books</h3><p>Track issued, claimed and refunded payments. Export an encrypted report for the people who reconcile payroll.</p></article>
        </div>
      </section>

      <section className="business-shell feature-spread" id="security">
        <article className="feature-panel private-panel">
          <p className="section-label">Private payouts</p><h2>Give each person their own pay details.</h2>
          <p>Send an individual claim link with an optional email check. For confidential token payroll, prepare an encrypted batch for registered accounts and settle it with the local prover on testnet.</p>
          <div className="record-art" aria-label="Illustrative encrypted payroll report"><div><FileCheck2 /><strong>Payroll report</strong><span>Encrypted</span></div><div><span>Recipient amount</span><b aria-label="hidden">••••••</b></div><div><KeyRound /><span>Opens with a viewing key</span></div></div>
          <Link href="/app/audit">Open audit workspace <ArrowUpRight size={16} /></Link>
        </article>
        <article className="feature-panel agent-panel">
          <p className="section-label">Agentic payments</p><h2>Let an agent trigger the invoice you approved.</h2>
          <p>Authorise one recipient, attach the invoice and set a spending cap. The agent must match the invoice before release. Your team has 15 minutes to veto a triggered payment.</p>
          <div className="record-art" aria-label="Example agent payment"><div><FileCheck2 /><strong>Invoice 024</strong><span>Example</span></div><div><span>Approved cap · before fees</span><b>250 USD</b></div><div><ShieldCheck /><span>15-minute veto window</span></div></div>
          <Link href="/app/agents">Review an agent proposal <ArrowUpRight size={16} /></Link>
        </article>
      </section>

      <section className="treasury-band"><div className="business-shell business-split"><div><p className="section-label">Treasury</p><h2>Know what’s available before payday.</h2></div><div><p>Check your funding balance and exchange rates in one place. Model what your reserve could earn before the next run. With a configured Blend pool, you can supply or withdraw test USDC.</p><Link href="/app/treasury">Open treasury <ArrowUpRight size={16} /></Link></div></div></section>

      <section id="platform" className="business-shell business-section"><div className="business-heading"><p className="section-label">Product walkthrough</p><h2>Explore the finance workspace.</h2></div><PlatformTabs /></section>

      <section className="control-section"><div className="business-shell business-split"><div><p className="section-label">Payment controls</p><h2>Keep approval with the people who own the funds.</h2></div><div className="control-list">
        <article><Fingerprint /><div><h3>Wallet approval</h3><p>Sign from your funding wallet or use a compatible testnet passkey wallet.</p></div></article>
        <article><ShieldCheck /><div><h3>Escrow and expiry</h3><p>Funds stay in escrow until claim or refund. Cancel an outstanding payment before it is claimed.</p></div></article>
        <article><KeyRound /><div><h3>Controlled audit access</h3><p>Share the encrypted report and viewing key with your reviewer. The report opens on their device.</p></div></article>
      </div></div></section>

      <section id="corridors" className="business-shell business-section"><div className="business-heading"><p className="section-label">Payout destinations</p><h2>Quote locally. Settle in USDC.</h2></div><div className="pay-stages">
        <article><h3>Set the amount</h3><p>Price a run in Ghanaian cedis, Nigerian naira or US dollars. Your team can review the USDC equivalent before funding.</p></article>
        <article><h3>Choose a wallet</h3><p>Recipients open their link, enter a wallet address and review the available route to Stellar, Base or Solana.</p></article>
        <article><h3>Get the receipt</h3><p>Each recipient can return to their link for payment status and a receipt. Finance can follow the same payout from the dashboard.</p></article>
      </div></section>

      <section id="questions" className="business-shell business-section faq-grid"><div><p className="section-label">Questions</p><h2>Before your first run</h2></div><div className="faq-list">{answers.map(([q,a]) => <details key={q}><summary>{q}<span className="faq-plus" aria-hidden /></summary><p>{a}</p></details>)}</div></section>
      <section className="business-end"><div className="business-shell"><h2>Take a pay run from roster to receipt.</h2><Link href="/app/payroll" className="btn-primary">Start a testnet pay run <ArrowRight size={17} /></Link></div></section>
    </main>
    <footer className="business-shell business-footer"><Logo /><span>Business payroll · Testnet</span><Link href="/app/payroll">Payroll</Link><Link href="/app">One-off payments</Link><Link href="/app/agents">Agents</Link><Link href="/app/treasury">Treasury</Link><Link href="/app/audit">Audit</Link></footer>
  </div>;
}
