import { createBrowserRouter } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { UploadPage } from "@/features/upload/UploadPage";
import { ReconstructionPage } from "@/features/reconstruction/ReconstructionPage";

export const router = createBrowserRouter([
  { element: <AppShell />, children: [
    { path: "/", element: <UploadPage /> },
    { path: "/reconstruction", element: <ReconstructionPage /> },
  ]},
]);
