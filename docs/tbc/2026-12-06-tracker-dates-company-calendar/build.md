# BUILD - Tracker start and end dates are the company's calendar days

### Zone flow\nread-path: companies.timezone -> getScheduleSettings -> trackerAppliesTo({...t, timeZone}) in scans, backfill, adoption, coverage; GET today = todayInTz(zone) -> datesLabel.\nwrite-path: tracker_hits written by the scans only for calls inside the local dates (POST/PATCH backfill queues those calls).
