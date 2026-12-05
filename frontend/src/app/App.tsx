import { RouterProvider } from "react-router-dom";
import { ReconstructionProvider } from "@/features/reconstruction/ReconstructionContext";
import { EditorProvider } from "@/features/nose-editor/EditorContext";
import { router } from "./routes";

export default function App() {
  return <ReconstructionProvider><EditorProvider><RouterProvider router={router} /></EditorProvider></ReconstructionProvider>;
}
