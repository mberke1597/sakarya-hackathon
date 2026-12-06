import { useEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import { ReconstructionPage } from "./ReconstructionPage";
import { useReconstruction } from "./ReconstructionContext";

/** /jobs/:jobId — işi bağlantıyla açar; sekme kapanıp açılsa da iş sunucuda sürer ve buradan izlenir. */
export function JobRoute() {
  const { jobId } = useParams();
  const { openJob } = useReconstruction();
  const open = useRef(openJob);
  open.current = openJob;
  useEffect(() => { if (jobId) open.current(jobId); }, [jobId]); // yalnız bağlantı değişince
  return <ReconstructionPage />;
}
