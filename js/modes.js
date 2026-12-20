// Cadence — conversation objectives ("modes"), conversational approaches ("angles"),
// and the illustrative examples used to show the model the level of thinking expected.

export const ANGLES = {
  thoughtful: { label: 'Thoughtful and intriguing', how: 'Notice something about the detail that is easy to overlook and be curious about what is behind it.' },
  playful: { label: 'Clever and playful', how: 'A light, good-natured tease or amusing observation drawn from the detail. Never at their expense.' },
  warm: { label: 'Warm and sincere', how: 'Plain, genuine interest. No cleverness for its own sake.' },
  confident: { label: 'Confident and charming', how: 'Relaxed self-assurance. No bragging, no seeking approval.' },
  intellectual: { label: 'Intellectually engaging', how: 'Offer an idea or a small theory about the detail that is worth thinking about.' },
  connect: { label: 'Connecting the dots', how: 'Link the two details into one observation that shows real attention.' },
  statement: { label: 'An observation, not a question', how: 'Do not ask anything. Make an observation that naturally invites a reply.' },
  natural: { label: 'Natural and conversational', how: 'Exactly how I would say it out loud. Unforced.' },
  meaningful: { label: 'Emotionally meaningful', how: 'Acknowledge what this seems to mean to them, without presuming to know their feelings.' },
  humorous: { label: 'Lighthearted and humorous', how: 'An original funny observation or scenario that comes from the context. No stock jokes.' },
  direct: { label: 'Bold and direct', how: 'Say clearly what I mean in few words. Respectful, no pressure.' },
  subtle: { label: 'Subtly flirtatious', how: 'A hint of attraction that stays light and deniable.' },
  charming: { label: 'Charming', how: 'Warm, slightly flattering attention to something they said or did, not to their looks.' },
  flirtplay: { label: 'Playfully flirtatious', how: 'Teasing banter with a clear spark. Good-natured.' },
  flirtconf: { label: 'Confidently flirtatious', how: 'Open interest stated with ease. No pressure and nothing crude.' },
  romantic: { label: 'Romantic', how: 'Sincere romantic warmth, proportionate to how well we know each other.' },
  calm: { label: 'Calm and clear', how: 'Steady and respectful. Name the issue without blame and leave room for their view.' },
  gracious: { label: 'Gracious', how: 'Kind and dignified. No guilt, no bargaining.' },
};

export const MODES = [
  { id: 'start', label: 'Start a conversation', short: 'Open', icon: 'spark', needs: 'profile',
    task: 'Write my opening message to {name}. It must show I paid attention to something specific and be easy and enjoyable to answer.',
    angles: ['thoughtful', 'playful', 'connect', 'warm', 'statement', 'intellectual', 'confident'] },
  { id: 'continue', label: 'Continue the conversation', short: 'Reply', icon: 'reply', needs: 'conversation',
    task: 'Write my next reply. Respond to {name}’s latest message first: answer anything they asked me (only with facts I have given about myself), pick up their tone, then move the conversation forward. Do not turn it into an interview.',
    angles: ['natural', 'playful', 'thoughtful', 'statement', 'warm', 'meaningful'] },
  { id: 'deeper', label: 'Dive deeper', short: 'Deeper', icon: 'depth', needs: 'any',
    task: 'Write a message that takes us somewhere more meaningful, growing naturally out of something {name} has already shared. Do not raise heavy or very private subjects they have not opened themselves.',
    angles: ['meaningful', 'thoughtful', 'intellectual', 'warm'] },
  { id: 'flirt', label: 'Introduce flirtation', short: 'Flirt', icon: 'heart', needs: 'any',
    task: 'Write a message that adds some romantic spark, tied to something real between us. Match the level of interest {name} has actually shown; never escalate past it.',
    angles: ['subtle', 'charming', 'flirtplay', 'flirtconf', 'direct', 'romantic'], pick: 'intensity' },
  { id: 'laugh', label: 'Make them laugh', short: 'Humor', icon: 'smile', needs: 'any',
    task: 'Write something genuinely funny for {name}, built from our conversation or their stated interests: a callback, an absurd-but-fitting scenario, a wry observation.',
    angles: ['humorous', 'playful', 'statement'] },
  { id: 'change', label: 'Change the subject', short: 'New topic', icon: 'turn', needs: 'conversation',
    task: 'The current topic has run its course. Write a message that moves us smoothly to a fresh topic, using something {name} mentioned before or something in their profile. Include a short, natural bridge so the change is not abrupt.',
    angles: ['natural', 'playful', 'thoughtful'] },
  { id: 'reengage', label: 'Re-engage', short: 'Re-engage', icon: 'refresh', needs: 'conversation',
    task: 'The conversation has gone quiet. Write a relaxed message that reopens it with something new and specific. No guilt, no “did you see my message”, no apology for the gap unless I caused it.',
    angles: ['natural', 'playful', 'warm', 'direct'], extra: 'gap' },
  { id: 'call', label: 'Suggest a call', short: 'Call', icon: 'phone', needs: 'conversation',
    task: 'Write a natural, low-pressure message suggesting we talk by phone or video, tied to something we have been discussing. Make it easy to say yes or to suggest another time.',
    angles: ['natural', 'confident', 'playful'] },
  { id: 'meet', label: 'Suggest meeting', short: 'Meet', icon: 'pin', needs: 'conversation',
    task: 'Write a message proposing we meet in person, growing out of something we have talked about. Suggest a specific kind of plan in a public place based on our shared interests. Low pressure; easy to accept or adjust. Do not invent venue names or my availability.',
    angles: ['confident', 'playful', 'natural', 'direct'], extra: 'meet' },
  { id: 'afterdate', label: 'Follow up after a date', short: 'After a date', icon: 'star', needs: 'any',
    task: 'We met in person. Write my follow-up message using what actually happened on the date as I describe it below. Specific, warm, proportionate to how it went.',
    angles: ['warm', 'playful', 'confident', 'meaningful'], extra: 'date' },
  { id: 'difficult', label: 'Difficult conversation', short: 'Difficult', icon: 'shield', needs: 'any',
    task: 'Write a message for a difficult moment: {difficult}. Be honest, respectful and emotionally steady. No blame, no guilt-tripping, no humor unless I ask for it.',
    angles: ['calm', 'warm', 'direct', 'gracious'], extra: 'difficult', serious: true },
  { id: 'custom', label: 'Custom objective', short: 'Custom', icon: 'pen', needs: 'any',
    task: 'Write a message that accomplishes exactly what I describe in my guidance below.',
    angles: ['natural', 'thoughtful', 'playful', 'warm'], extra: 'required-guidance' },
];
export const modeById = (id) => MODES.find((m) => m.id === id) || MODES[0];

export const DIFFICULT_KINDS = ['Clearing up a misunderstanding', 'Expressing a concern', 'Setting a boundary', 'Talking about what we each want', 'Addressing inconsistent communication', 'Responding to rejection', 'Clarifying expectations', 'Being vulnerable about something', 'Apologizing', 'Respectfully ending things'];
export const FLIRT_LEVELS = [['subtle', 'Subtle'], ['charming', 'Charming'], ['flirtplay', 'Playful'], ['flirtconf', 'Confident'], ['direct', 'Direct'], ['romantic', 'Romantic']];
export const GAP_OPTIONS = ['Less than a day', '1–2 days', '3–6 days', '1–2 weeks', 'Longer than 2 weeks'];

export const QUICK_ENHANCE = ['More playful', 'More intriguing', 'More sophisticated', 'More romantic', 'More flirtatious', 'More confident', 'More humorous', 'More thoughtful', 'More personal', 'More emotionally intelligent', 'More natural', 'More concise', 'Less formal', 'Less aggressive', 'Less enthusiastic', 'Less predictable', 'Add a question', 'Remove the question', 'Add a personal connection', 'Reference earlier conversation', 'Make it sound more like me'];

export const FEEDBACK = [
  { id: 'like_me', label: 'This sounds like me', kind: 'sample' },
  { id: 'not_me', label: 'This doesn’t sound like me', pref: 'Stay closer to my real writing samples; earlier suggestions drifted from my voice.' },
  { id: 'generic', label: 'Too generic', pref: 'Be more specific: every message must hinge on a concrete detail.' },
  { id: 'formal', label: 'Too formal', pref: 'Use more casual, relaxed wording.' },
  { id: 'basic', label: 'Too basic', pref: 'Avoid simple, obvious questions; offer a sharper observation.' },
  { id: 'intellectual', label: 'Too intellectual', pref: 'Keep it lighter and less cerebral.' },
  { id: 'long', label: 'Too long', pref: 'Keep messages shorter.' },
  { id: 'enthusiastic', label: 'Too enthusiastic', pref: 'Tone down enthusiasm; stay understated.' },
  { id: 'aggressive', label: 'Too aggressive', pref: 'Be less forward and less intense.' },
  { id: 'flirty', label: 'Too flirtatious', pref: 'Use less flirtation.' },
  { id: 'not_flirty', label: 'Not flirtatious enough', pref: 'A little more flirtation is welcome.' },
  { id: 'boring', label: 'Not interesting enough', pref: 'Take a more surprising or intriguing angle.' },
  { id: 'repetitive', label: 'Too repetitive', pref: 'Vary structure and topics more between suggestions.' },
  { id: 'artificial', label: 'Too artificial', pref: 'Write the way a person actually texts; nothing polished or essay-like.' },
  { id: 'approach', label: 'I really like this approach', kind: 'approach' },
  { id: 'more', label: 'More like this', kind: 'sample' },
  { id: 'never', label: 'Never suggest something like this again', kind: 'never' },
];

// Illustrations of the reasoning expected. Shown to the model one at a time as a demonstration of
// *thinking*, about a different person. Output resembling any of them is rejected by quality control.
export const EXAMPLES = [
  { tags: ['thoughtful', 'start'], detail: 'She has traveled to 32 countries, likes spontaneous weekend trips, and says Italy is her favorite.', weak: 'What’s your favorite place in Italy?', strong: 'Thirty-two countries and Italy still wins. I’m curious whether it was the country itself or a particular moment there that made everywhere else a little harder to compete with.' },
  { tags: ['intellectual', 'connect', 'start'], detail: 'She is a corporate attorney who enjoys gardening, painting, and time in nature.', weak: 'How did you get into gardening?', strong: 'I find it interesting that someone who spends much of her professional life working with logic, structure and carefully chosen words gravitates toward painting and gardening in her free time. Is that where you get to enjoy a little unpredictability?' },
  { tags: ['playful', 'humorous', 'flirtplay'], detail: 'She says she is highly competitive at board games and makes exceptional margaritas.', weak: 'What’s your favorite board game?', strong: 'I’m trying to determine whether the exceptional margaritas and the fiercely competitive board game personality are independent qualities or part of a highly effective winning strategy.' },
  { tags: ['meaningful', 'deeper', 'warm'], detail: 'She has entered a new chapter after raising her children and is rediscovering her own interests.', weak: 'What do you like doing now?', strong: 'After spending so many years making room for everyone else’s interests and ambitions, has there been anything you’ve rediscovered about yourself that you’d almost forgotten was there?' },
  { tags: ['connect', 'confident'], detail: 'She loves live jazz, collects vintage furniture, and explores historic neighborhoods.', weak: 'What kind of music do you like?', strong: 'Between the jazz, vintage furniture and historic neighborhoods, I get the impression you’d have a pretty good answer to this. If you could spend one evening in any city during any decade, where would I find you?' },
  { tags: ['continue', 'natural', 'meaningful'], detail: 'Earlier she mentioned restoring her grandmother’s antique radio. Now she says it finally works and picked up a local jazz station.', weak: 'What’s your favorite jazz song?', strong: 'There’s something particularly fitting about your grandmother’s radio coming back to life with a little jazz. Did hearing it play again bring back any memories you weren’t expecting?' },
  { tags: ['meet', 'call', 'direct', 'subtle', 'charming'], detail: 'We have spent several exchanges praising small independent restaurants and avoiding chains.', weak: 'Want to get dinner sometime?', strong: 'Given the amount of time we’ve devoted to evaluating the merits of independently owned restaurants, I think we’re approaching the point where some actual field research might be appropriate.' },
  { tags: ['statement'], detail: 'She spontaneously booked a flight to Portugal because she needed a change of scenery.', weak: 'How was Portugal?', strong: 'I appreciate that your solution to needing a change of scenery involved an international departure terminal. That’s a level of commitment to solving a problem that I can respect.' },
];
