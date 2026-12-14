/** An alert from GET /hikes/alerts: a hiker who is overdue, or who came back after the staff were alerted. */
export interface HikeAlert {
  id: number;
  hikeId: number;
  hikerName: string;
  destination: string;
  /** UTC, YYYY-MM-DDTHH:MM:SSZ */
  expectedReturnAt: string;
  kind: 'overdue' | 'returned';
  /** 2 to 6 for an overdue alert, null for a returned one */
  overdueHours: number | null;
  createdAt: string;
}