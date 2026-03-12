"use client";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect } from "react";

interface Location {
  name: string;
  lat: number;
  lng: number;
  category?: string;
  address?: string;
}

interface MapProps {
  locations: Location[];
}

// Fix Leaflet default marker icons in Next.js
const defaultIcon = L.icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

export default function Map({ locations }: MapProps) {
  useEffect(() => {
    L.Marker.prototype.options.icon = defaultIcon;
  }, []);

  const center: [number, number] =
    locations.length > 0
      ? [locations[0].lat, locations[0].lng]
      : [39.8283, -98.5795];

  return (
    <MapContainer
      center={center}
      zoom={4}
      style={{ height: "100%", width: "100%" }}
      scrollWheelZoom={true}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {locations.map((loc, i) => (
        <Marker key={i} position={[loc.lat, loc.lng]} icon={defaultIcon}>
          <Popup>
            <strong>{loc.name}</strong>
            {loc.category && <br />}
            {loc.category && <span>Category: {loc.category}</span>}
            {loc.address && <br />}
            {loc.address && <span>{loc.address}</span>}
            <br />
            <small>
              {loc.lat.toFixed(4)}, {loc.lng.toFixed(4)}
            </small>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
