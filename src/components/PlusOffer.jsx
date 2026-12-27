import { usePlanning } from '../lib/planning.js';
import { PlanOfferButton } from './PlanLimit.jsx';

const fields = {
  trips: 'active_trips', switch: 'activation_days', collaborators: 'collaborators_per_trip',
  storage: 'storage_mb', links: 'links_per_trip',
};

export default function PlusOffer({ feature = 'trips' }) {
  const { plan, comparison } = usePlanning();
  const field = fields[feature];
  if (plan !== 'free' || comparison?.current?.name !== 'free' || !Number.isInteger(comparison.plus?.[field])) return null;
  return <PlanOfferButton plans={comparison} field={field} feature={feature} />;
}
