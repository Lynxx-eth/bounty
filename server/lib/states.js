/* State machines (spec section 3). Every transition is validated on the server. */
import { conflict } from './http.js';

export const BOUNTY = {
  draft: ['awaiting_funding', 'cancelled'],
  awaiting_funding: ['draft', 'open', 'cancelled'],
  open: ['in_progress', 'under_review', 'paused', 'cancelled', 'disputed', 'completed'],
  in_progress: ['under_review', 'paused', 'disputed', 'completed', 'open'],
  under_review: ['in_progress', 'open', 'completed', 'paused', 'disputed'],
  paused: ['open', 'in_progress', 'under_review', 'cancelled'],
  disputed: ['open', 'in_progress', 'under_review', 'completed', 'cancelled'],
  completed: [],
  cancelled: [],
};
export const APPLICATION = {
  pending: ['accepted', 'rejected', 'withdrawn'],
  accepted: ['withdrawn'],
  rejected: [],
  withdrawn: [],
};
export const SUBMISSION = {
  submitted: ['under_review', 'revision_requested', 'approved', 'rejected', 'disputed'],
  under_review: ['revision_requested', 'approved', 'rejected', 'disputed'],
  revision_requested: ['disputed'],
  approved: ['disputed'],
  rejected: ['disputed'],
  disputed: ['approved', 'rejected', 'revision_requested'],
};
export const PAYMENT = {
  unfunded: ['funding_pending'],
  funding_pending: ['funded', 'failed', 'disputed'],
  funded: ['refunded', 'disputed'],
  payout_pending: ['paid', 'failed', 'disputed', 'refunded'],
  paid: ['disputed'],
  failed: [],
  refunded: [],
  disputed: ['funding_pending', 'funded', 'payout_pending', 'paid', 'failed', 'refunded'],
};
export const REPORT = {
  submitted: ['triaging', 'needs_info', 'accepted', 'duplicate', 'out_of_scope', 'rejected'],
  triaging: ['needs_info', 'accepted', 'duplicate', 'out_of_scope', 'rejected'],
  needs_info: ['triaging', 'accepted', 'duplicate', 'out_of_scope', 'rejected'],
  accepted: ['resolved'],
  duplicate: [],
  out_of_scope: [],
  rejected: [],
  resolved: [],
};

const MACHINES = { bounty: BOUNTY, application: APPLICATION, submission: SUBMISSION, payment: PAYMENT, report: REPORT };

export function canMove(kind, from, to) { return (MACHINES[kind][from] || []).includes(to); }
export function assertMove(kind, from, to) {
  if (!canMove(kind, from, to)) throw conflict(`This ${kind} is ${label(from)} and cannot move to ${label(to)}.`, { from, to });
}
export const label = (s) => String(s || '').replace(/_/g, ' ');

/* bounty states in which contributors are working and money may be owed */
export const ACTIVE = ['open', 'in_progress', 'under_review'];
