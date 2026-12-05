import { RouterProvider } from "react-router-dom";
import { ReconstructionProvider } from "@/features/reconstruction/ReconstructionContext";
import { router } from "./routes";

export default function App() {
  return <ReconstructionProvider><RouterProvider router={router} /></ReconstructionProvider>;
}
