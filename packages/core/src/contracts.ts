/**
 * Response shapes the API sends and the web app reads. Dates cross the wire as
 * ISO strings.
 */

export type ClientSummary = {
  id: string;
  name: string;
  sector: string;
  country: string;
  contactName: string;
  contactEmail: string;
  baseCurrency: string;
  sites: number;
  employees: number;
  /** Sum of every cycle's estimated value. */
  value: number;
  /** Outstanding on issued invoices, in base currency. */
  balance: number;
  /** State of the live cycle (latest that is not withdrawn/refused), else latest. */
  state: string | null;
  certified: boolean;
  next: { start: string; title: string } | null;
};
