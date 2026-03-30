export interface StoopItem {
  id: string;
  imageUrl: string;
  description: string;
  location: {
    lat: number;
    lng: number;
    address: string;
  };
  postedAt: string;
  sourceUrl: string;
}
