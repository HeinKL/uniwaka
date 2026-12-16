export type Coord = { latitude: number; longitude: number };

/** Every trip goes to or from the campus (see CAMPUS in data/campus.ts). */
export type Direction = 'toCampus' | 'fromCampus';

/** Fields shared by rides and lift requests: the campus is always the other end. */
export type Trip = {
  direction: Direction;
  /** The non-campus end: pickup spot (to campus) or drop-off area (from campus). */
  place: string;
  /** Map position of `place`. A meeting spot, not anyone's home. */
  spot: Coord;
  /**
   * ISO timestamp of the time at the campus: arrival for `toCampus`, departure for `fromCampus`.
   * (Named after the `depart_at` column.) Show it with `formatTripTime()`.
   */
  departAt: string;
};

export type Member = {
  id: string;
  name: string;
  neighborhood: string;
  /** Offers this member has posted (from loaded trips) */
  ridesGiven: number;
};

export type RequestStatus = 'pending' | 'accepted';

export type SeatRequest = {
  /** seat_requests.id in the database */
  id: string;
  memberId: string;
  status: RequestStatus;
  thanked: boolean;
  /** Where the rider is picked up (to Unitec) or dropped off (from Unitec); none = the ride's spot */
  pickup?: { place: string; spot: Coord };
};

/** A drive offered by a member, with seats others can request. */
export type Ride = Trip & {
  id: string;
  driver: Member;
  seatsTotal: number;
  /** Seat requests; only `accepted` ones take a seat */
  requests: SeatRequest[];
  /** Approximate one-way distance, used for impact estimates */
  distanceKm: number;
  repeatWeekly?: boolean;
  notes?: string;
  /** The driver cancelled it. Only kept (and loaded) for riders who had asked to join. */
  cancelled?: boolean;
  /** The driver tapped "Finish trip" */
  finished?: boolean;
  /** Requests close this many minutes before the driver has to leave */
  noticeMin: number;
  /** Most extra minutes the driver will add for pickups, in total */
  maxExtraMin: number;
  /** I rode in this trip and thanked the driver (derived from my seat request) */
  thanked?: boolean;
};

/** A rider asking for a lift, so nearby drivers can offer one. */
export type RideNeed = Trip & {
  id: string;
  rider: Member;
};

export type Profile = {
  name: string;
  neighborhood: string;
  /** The member's usual spot (suburb / pickup point), used to surface matching rides first */
  routeFrom: string;
  /** Exact pin of the usual spot (map, location or address), null for older profiles */
  spot: Coord | null;
  /** Always the campus for now; kept as a column so other destinations can be added later */
  routeTo: string;
};

export type NewRideInput = {
  direction: Direction;
  place: string;
  spot: Coord;
  departAt: Date;
  seatsTotal: number;
  repeatWeekly: boolean;
  notes?: string;
  noticeMin: number;
  maxExtraMin: number;
};

export type NewNeedInput = {
  direction: Direction;
  place: string;
  spot: Coord;
  departAt: Date;
};
