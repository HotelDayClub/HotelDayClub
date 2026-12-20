// Public destination cards. `areas` must match hotels.area exactly.
// An empty list means nothing is listed there, so the card is "Coming soon".
// `id` is the waitlist value. `slug` is the public URL under /destinations/.
const DESTINATIONS = [
  {
    id: 'sydney-cbd', slug: 'sydney', name: 'Sydney CBD', areas: ['CBD & Harbour'], icon: 'city',
    title: 'Sydney hotel pool day passes',
    description: 'Hotel pool, gym and spa day passes in the Sydney CBD. No room needed. Example listings here are fictional until a hotel joins.',
    intro: 'A hotel pool, gym or spa in the Sydney CBD, for the day, without booking a room. Anything listed below is a fictional example. It does not mean a hotel has signed up.',
    about: "In the city, a hotel pool or spa day can be a swim before lunch, a quiet afternoon indoors or a gym session without a membership. Think of a workday break, a rainy weekend or a staycation at home. When real hotels join, each listing will show its hours, what is included and the full price before you book.",
    faqs: [["Can I book a hotel pool in the Sydney CBD without staying there?", "Yes, that is what a day pass is for. You book the pool, spa or gym for set hours and do not need a room."], ["Are indoor pools useful on a rainy day?", "They can be. Each listing says whether the pool is indoor or outdoor and whether it is heated. Rain on its own is not a closure."]],
    nearby: ["north-sydney", "eastern-suburbs", "parramatta"],
  },
  {
    id: 'bondi', slug: 'bondi', name: 'Bondi & Eastern Beaches', areas: ['Eastern Beaches'], icon: 'wave',
    title: 'Bondi hotel pool day passes',
    description: 'Pool and spa day passes around Bondi and the Eastern Beaches. Example listings are fictional until a hotel joins Hotel Day Club.',
    intro: 'Day passes for a hotel pool or spa around Bondi and the Eastern Beaches. The cards below are fictional examples with stock photos, not hotels that have joined.',
    about: "Around Bondi and the Eastern Beaches, a day pass suits a beach day that ends with a swim in a hotel pool, or a relaxed afternoon away from the sand. When real hotels join, listings will show the pool type, hours, age rules and what is included.",
    faqs: [["What is the difference between a beach day and a hotel pool day?", "A hotel pool day is booked for set hours, usually with a lounger or daybed, towels and change rooms as listed. You check in at the hotel desk."], ["Can I bring children to a Bondi area pool?", "It depends on the hotel. Each hotel sets its own age rules and kids hours, and the listing shows them before you book."]],
    nearby: ["eastern-suburbs", "sydney", "manly"],
  },
  {
    id: 'manly', slug: 'manly', name: 'Manly & Northern Beaches', areas: ['Northern Beaches'], icon: 'beach',
    title: 'Manly hotel pool day passes',
    description: 'Hotel pool day passes in Manly and the Northern Beaches. Example listings are fictional until a hotel joins Hotel Day Club.',
    intro: 'A hotel pool for the day in Manly and the Northern Beaches, with no overnight stay. Listings here are examples so you can see the shape of a page. No hotel has signed up.',
    about: "Manly and the Northern Beaches are made for slow days by the water. A hotel pool or daybed nearby can be a calm base for a few hours, with no overnight stay. Listings here are examples for now, and real hotels will show their own hours and rules.",
    faqs: [["How do I get to a Manly day pass?", "Each listing will show the address and how to get there, including nearby transport where the hotel provides it."], ["Do I need to book a room to use a hotel pool in Manly?", "No. A day pass covers the pool or facilities for the hours shown, with no room and no overnight stay."]],
    nearby: ["sydney", "north-sydney", "bondi"],
  },
  {
    id: 'north-sydney', slug: 'north-sydney', name: 'North Sydney', areas: ['North Sydney'], icon: 'skyline',
    title: 'North Sydney hotel day passes',
    description: 'Hotel pool and gym day passes in North Sydney. Example listings are fictional until a hotel joins Hotel Day Club.',
    intro: 'North Sydney day passes cover a hotel pool or gym for set hours. The example on this page is fictional. It is here to show the listing, not a partnership.',
    about: "North Sydney suits a pool or gym day between work and home, or a weekend swim with harbour views. A day pass gives you set hours at a hotel without booking a room. The example on this page shows how a listing looks.",
    faqs: [["Can I use a hotel gym in North Sydney for the day?", "Some passes include gym access and some offer it as a paid add-on. The listing says which applies before you book."], ["Is North Sydney close to the city?", "Yes. It is just across the harbour from the Sydney CBD, so it is easy to pair with a day in the city."]],
    nearby: ["sydney", "manly", "parramatta"],
  },
  {
    id: 'eastern-suburbs', slug: 'eastern-suburbs', name: 'Eastern Suburbs', areas: ['Eastern Suburbs'], icon: 'palm',
    title: 'Eastern Suburbs hotel day passes',
    description: 'Hotel pool and spa day passes in the Eastern Suburbs. Example listings are fictional until a hotel joins Hotel Day Club.',
    intro: 'Pool and spa day passes in the Eastern Suburbs, booked for the day. The example listing is not a real hotel, and the photos are stock.',
    about: "The Eastern Suburbs, including spots like Double Bay and Rose Bay, are known for harbour-side hotels with pools and spas. A day pass lets locals enjoy them for a few hours without staying overnight. Example listings are fictional until a hotel joins.",
    faqs: [["What might a spa day pass include?", "It depends on the hotel. A pass might cover a pool, sauna or steam room. Treatments are only included where the listing says so."], ["Is food included in a day pass?", "Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue."]],
    nearby: ["bondi", "sydney", "north-sydney"],
  },
  {
    id: 'parramatta', slug: 'parramatta', name: 'Parramatta', areas: ['Parramatta'], icon: 'park',
    title: 'Parramatta hotel day passes',
    description: 'Hotel pool day passes in Parramatta. Example listings are fictional until a hotel joins Hotel Day Club.',
    intro: 'A Parramatta hotel pool for the day, without a room. The example listing is fictional and is not a hotel that has agreed to take day guests.',
    about: "Parramatta is the centre of Western Sydney, and a hotel pool day there can be an easy weekend plan for families and friends who live nearby. Real listings will show hours, age rules, parking and what is included.",
    faqs: [["Is parking available at Parramatta hotels?", "It varies. Each listing says whether parking is included, available as a paid add-on, or not offered."], ["Are hotel pools in Parramatta good for families?", "Some welcome children and some are adults only. The listing shows the age rule and any kids hours."]],
    nearby: ["sydney", "north-sydney", "bondi"],
  },
  {
    id: 'melbourne', slug: 'melbourne', name: 'Melbourne', areas: ['Melbourne'], icon: 'laneway',
    title: 'Melbourne hotel day passes',
    description: 'Hotel pool, gym and spa day passes in Melbourne are not listed yet. Join the waitlist and we will write when a hotel is ready.',
    intro: 'Melbourne is on the list of places Hotel Day Club wants to cover. There is no hotel listing here yet, and none of the example hotels on the homepage are in Melbourne.',
    about: "Melbourne has a strong hotel and wellness scene, from city rooftops to bayside pools, and indoor pools are a comfortable choice through the cooler months. We would love to bring day passes to Melbourne once hotels there are ready.",
    faqs: [["Can I join the waitlist for Melbourne?", "Yes. Join the waitlist and choose Melbourne, and we will email you when a pass opens there."], ["Will Melbourne listings show if a pool is heated?", "Yes. Every listing shows whether the pool is indoor or outdoor and heated or unheated."]],
    nearby: ["sydney", "perth", "brisbane"],
  },
  {
    id: 'brisbane', slug: 'brisbane', name: 'Brisbane', areas: ['Brisbane'], icon: 'river',
    title: 'Brisbane hotel day passes',
    description: 'Hotel pool, gym and spa day passes in Brisbane are not listed yet. Join the waitlist and we will write when a hotel is ready.',
    intro: 'Brisbane day passes are not open. This page is a place to land while we talk to hotels. Nothing here is a booking you can make today.',
    about: "Brisbane's warm weather makes a pool day an easy plan for much of the year, whether that is a riverside hotel pool or a spa afternoon. We will add Brisbane listings when a hotel there is ready to welcome day guests.",
    faqs: [["When will Brisbane day passes open?", "We do not have a date yet. Join the waitlist and we will email you when a Brisbane hotel is ready."], ["What should I bring to an outdoor pool day?", "Swimwear and sunscreen. Towels are included unless the listing says to bring your own."]],
    nearby: ["gold-coast", "byron-bay", "sydney"],
  },
  {
    id: 'gold-coast', slug: 'gold-coast', name: 'Gold Coast', areas: ['Gold Coast'], icon: 'coast',
    title: 'Gold Coast hotel day passes',
    description: 'Hotel pool and spa day passes on the Gold Coast are not listed yet. Join the waitlist and we will write when a hotel is ready.',
    intro: 'The Gold Coast is a natural fit for a pool day pass, and there is no listing here yet. Join the waitlist if you want a note when a hotel is ready.',
    about: "The Gold Coast is built around sun, surf and resort pools, which makes it a natural place for a day pass by the water. There are no listings here yet. Join the waitlist if you would like to hear when one opens.",
    faqs: [["Can visitors use a hotel day pass on the Gold Coast?", "Yes. Day passes are open to locals and visitors alike, as long as the person booking is 18 or over and the hotel age rules are met."], ["Can I book a daybed for two?", "Some hotels offer daybeds or similar seating. The listing shows how many guests each pass fits and whether the price is per person or per booking."]],
    nearby: ["brisbane", "byron-bay", "sydney"],
  },
  {
    id: 'byron-bay', slug: 'byron-bay', name: 'Byron Bay', areas: ['Byron Bay'], icon: 'lighthouse',
    title: 'Byron Bay hotel day passes',
    description: 'Hotel pool and spa day passes in Byron Bay are not listed yet. Join the waitlist and we will write when a hotel is ready.',
    intro: 'Byron Bay is coming later. There is no example listing for this coast, and no hotel here has joined Hotel Day Club.',
    about: "Byron Bay is a favourite for slow, relaxed days, and a hotel pool or spa session fits that pace well. There is no listing here yet, and we will add one when a hotel is ready.",
    faqs: [["Are there spa day passes in Byron Bay?", "Not yet. When hotels join, each listing will say whether spa facilities are included."], ["How will I know when Byron Bay opens?", "Join the waitlist and choose Byron Bay, and we will email you when a pass opens."]],
    nearby: ["gold-coast", "brisbane", "sydney"],
  },
  {
    id: 'cairns', slug: 'cairns', name: 'Cairns & Port Douglas', areas: ['Cairns & Port Douglas'], icon: 'reef',
    title: 'Cairns and Port Douglas day passes',
    description: 'Hotel pool day passes in Cairns and Port Douglas are not listed yet. Join the waitlist and we will write when a hotel is ready.',
    intro: 'Cairns and Port Douglas are on the map for later. There is no pool day pass to book here yet.',
    about: "Cairns and Port Douglas are a gateway to the reef and the tropical north, where a resort pool is a lovely way to spend a warm afternoon. There is no day pass to book here yet.",
    faqs: [["Will tropical resort pools be listed?", "That is the plan for later. Listings will show the pool, hours and what is included once a hotel joins."], ["Can I get an update for Cairns?", "Yes. Join the waitlist and we will email you when a pass opens near you."]],
    nearby: ["brisbane", "gold-coast", "byron-bay"],
  },
  {
    id: 'perth', slug: 'perth', name: 'Perth', areas: ['Perth'], icon: 'sun',
    title: 'Perth hotel day passes',
    description: 'Hotel pool, gym and spa day passes in Perth are not listed yet. Join the waitlist and we will write when a hotel is ready.',
    intro: 'Perth day passes are not listed. This page is only a marker. We will use it when a hotel there is ready to take day guests.',
    about: "Perth has sunny days, river and beachside hotels, and a relaxed pace that suits a pool or spa day. There are no Perth listings yet. This page will grow when a hotel there is ready to take day guests.",
    faqs: [["Is Hotel Day Club only for the east coast?", "No. Hotel Day Club is for hotels and guests across Australia, and Perth is on the list of places we want to cover."], ["How do I hear about Perth?", "Join the waitlist and choose Perth, and we will email you when a pass opens there."]],
    nearby: ["melbourne", "sydney", "brisbane"],
  },
];

const PATHS = {
  city: '<path d="M4 20V9l5-3v14"/><path d="M9 20V4l6 3v13"/><path d="M15 20v-8l5 2v6"/><path d="M3 20h18"/>',
  wave: '<path d="M3 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/><path d="M3 19c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/>',
  beach: '<path d="M4 18c2.5-3 5-3 8 0s5.5 3 8 0"/><path d="M12 14V5"/><path d="M12 7c3 1 4 3 4 3"/>',
  skyline: '<path d="M3 20h18"/><path d="M6 20V8h4v12"/><path d="M10 20V4h5v16"/><path d="M15 20v-7h4v7"/>',
  palm: '<path d="M12 21V11"/><path d="M12 11C8 10 6 7 5 4c3 1 5 2 7 4 2-2 4-3 7-4-1 3-3 6-7 7z"/>',
  park: '<path d="M4 18h16"/><path d="M7 18V9l5-4 5 4v9"/><path d="M10 18v-4h4v4"/>',
  laneway: '<path d="M5 20V7l4-3v16"/><path d="M9 20V9l6-2v13"/><path d="M15 20V8l4 1v11"/>',
  river: '<path d="M4 8c3 2 5 2 8 0s5-2 8 0"/><path d="M4 13c3 2 5 2 8 0s5-2 8 0"/><path d="M4 18c3 2 5 2 8 0s5-2 8 0"/>',
  coast: '<path d="M3 16c2 2 4 2 6 0s4-2 6 0 4 2 6 0"/><circle cx="17" cy="7" r="2.2"/>',
  lighthouse: '<path d="M10 20V9l2-4 2 4v11"/><path d="M8 20h8"/><path d="M9 12h6"/><path d="M4 9h4M16 9h4"/>',
  reef: '<path d="M4 16c2-4 4-4 6 0"/><path d="M10 16c1.5-5 4-6 7-3"/><path d="M8 20h10"/><circle cx="16" cy="8" r="1.4"/>',
  sun: '<circle cx="12" cy="12" r="3.2"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4"/>',
};

function destIcon(kind) {
  const body = PATHS[kind] || PATHS.sun;
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

function destinationBySlug(slug) {
  return DESTINATIONS.find(d => d.slug === slug) || null;
}

function guestAreaName(area) {
  const raw = String(area || '').trim();
  if (!raw) return '';
  for (const d of DESTINATIONS) {
    if ((d.areas || []).includes(raw)) return d.name;
  }
  return raw;
}

module.exports = { DESTINATIONS, destIcon, destinationBySlug, guestAreaName };
