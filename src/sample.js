// A lived-in sweater, so a first-time visitor sees moths, darns and stitches straight away.
import { knit, finish, say } from './agent.js';
import { libraryMotif } from '../public/yarn.js';

const H = 3600e3, D = 24 * H;
export function wearSample(s, now = Date.now()) {
  const add = (age, motif, kind, title, text, dueIn, doneIn) => {
    const p = knit(s, { title, text, kind, motif: libraryMotif(motif), due: dueIn == null ? undefined : new Date(now + dueIn).toISOString() });
    p.createdAt = new Date(now - age).toISOString();
    if (doneIn != null) finish(p, now + doneIn);
    p.nagged = true;
  };
  add(20 * D, 'sheep', 'memory', 'First stitch', 'The day this sweater was cast on.');
  add(19 * D, 'mug', 'person', 'Priya takes oat milk', 'Priya drinks flat whites with oat milk and is allergic to hazelnut.');
  add(17 * D, 'book', 'promise', 'Finish the grant report', 'Send the final grant report to Tomas.', -12 * D, -12.5 * D);
  add(15 * D, 'cake', 'person', "Mum's birthday", "Mum's birthday is 14 March. She wants a lemon cake, not a chocolate one.");
  add(13 * D, 'phone', 'promise', 'Call the dentist', 'Book the check-up that has been put off since summer.', -3 * D);
  add(11 * D, 'plane', 'memory', 'Lisbon in spring', 'Wants to go to Lisbon in April, by train if it is not ridiculous.');
  add(9 * D, 'star', 'joy', 'Ran 10k', 'Ran ten kilometres without stopping for the first time.');
  add(8 * D, 'house', 'promise', 'Fix the kitchen tap', 'Replace the washer in the dripping kitchen tap.', -6 * D, -5 * D);
  add(6 * D, 'heart', 'memory', "Dad's old jumper", "Kept Dad's green jumper. It still smells of the workshop.");
  add(4 * D, 'gift', 'promise', 'Post Leo his present', 'Post the wooden train to Leo.', -8 * H);
  add(2 * D, 'tree', 'joy', 'Tree is up', 'Got the tree up. The cat has already been in it.');
  add(5 * H, 'snowman', 'promise', 'Snowman with the twins', 'Promised the twins a snowman.', 2 * D);
  s.sample = true;
  say(s, 'nana', 'This is a sample sweater, so you can see how one wears in. The moths have been at the dentist for three days. Tap a patch, or tell me something of your own.', { proactive: true, trace: [] });
}
