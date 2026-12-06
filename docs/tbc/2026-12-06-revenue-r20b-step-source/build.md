# BUILD - Each next step says which call it came from; one resting on calls over two weeks old says to check it

### Next-step source
read-path: GET/POST /brief -> callDates -> DealBrief StepSource(stepSource(cites, callDates, today)).
write-path: none.
