export class TableSeating {
    public table_number: number;
    public booking_id: number;
    public assigned_seats: number;    // seats of this booking at this table
    public hiker_id: number | null;   // null for bookings of temporary hikers
    public full_name: string;         // of the hiker or of the temporary hiker

    constructor(table_number: number, booking_id: number, assigned_seats: number,
                hiker_id: number | null, full_name: string) {
        this.table_number = table_number;
        this.booking_id = booking_id;
        this.assigned_seats = assigned_seats;
        this.hiker_id = hiker_id;
        this.full_name = full_name;
    }
}
