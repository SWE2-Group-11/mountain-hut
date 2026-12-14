export type BookingStatus = "confirmed" | "waiting" | "offered";

export class Booking {
    public id: number;
    public hiker_id: number | null;   // null for bookings of temporary hikers
    public status: BookingStatus;

    constructor(id: number, hiker_id: number | null, status: BookingStatus) {
        this.id = id;
        this.hiker_id = hiker_id;
        this.status = status;
    }
}