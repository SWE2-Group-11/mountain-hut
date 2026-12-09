export class HikePartyMember {
    public id: number;
    public hike_id: number;
    public full_name: string;
    public mobile_number: string | null;
    public emergency_contact: string | null;

    constructor(hike_id: number, id: number, full_name: string, mobile_number: string | null, emergency_contact: string | null) {
        this.hike_id = hike_id;
        this.id = id;
        this.full_name = full_name;
        this.mobile_number = mobile_number;
        this.emergency_contact = emergency_contact;
    }
}