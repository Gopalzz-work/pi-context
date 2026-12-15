import { appendFileSync } from 'node:fs';

export default function bridge() {
  appendFileSync('loaded', '1');
}
