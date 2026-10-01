import { auditEvents } from './audit';
import { authSchema } from './auth';
import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
} from './savings';
import { AUTH_SCHEMA_SQL } from './sql';

export const schema = {
  ...authSchema,
  providers,
  accounts,
  balanceSnapshots,
  rateHistory,
  contributions,
  auditEvents,
};

export { account, authSchema, session, user, verification } from './auth';
export {
  accountSourceEnum,
  accountSourceValues,
  accountStatusEnum,
  accountStatusValues,
  accountTypeEnum,
  accountTypeValues,
  accounts,
  balanceSnapshots,
  contributions,
  isaTypeEnum,
  isaTypeValues,
  providers,
  rateHistory,
} from './savings';
export { auditEvents } from './audit';
export { AUTH_SCHEMA_SQL };
