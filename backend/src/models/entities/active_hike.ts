export class ActiveHike {
    public id: number;
    public hiker_id: number;
    public hiker_name: string;
    public hiker_mobile_number: string;
    public hiker_emergency_contact: string | null;
    public destination: string;
    public route: string;
    public passage_points: string[];
    public planned_departure_at: string;
    public expected_return_at: string;
    public overdue: boolean;

    constructor(
        id: number,
        hiker_id: number,
        hiker_name: string,
        hiker_mobile_number: string,
        hiker_emergency_contact: string | null,
        destination: string,
        route: string,
        passage_points: string[],
        planned_departure_at: string,
        expected_return_at: string,
        overdue: boolean
    ) {
        this.id = id;
        this.hiker_id = hiker_id;
        this.hiker_name = hiker_name;
        this.hiker_mobile_number = hiker_mobile_number;
        this.hiker_emergency_contact = hiker_emergency_contact;
        this.destination = destination;
        this.route = route;
        this.passage_points = passage_points;
        this.planned_departure_at = planned_departure_at;
        this.expected_return_at = expected_return_at;
        this.overdue = overdue;
    }
}
