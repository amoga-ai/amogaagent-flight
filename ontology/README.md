# ontology

Business terms and data model.

| Entity | Key fields |
|---|---|
| Flight | flightNumber, airline, from, to, departure, arrival, price, status |
| Booking | confirmationNumber, flightNumber, passengerName, seatNumber |
| Airport | code, name, city, timezone, terminals, averageDelay |
| Baggage | airline, class, carryOnBags, checkedBags, maxWeightPerBag, oversizeFee |

Source: agent/lib/flights.ts

