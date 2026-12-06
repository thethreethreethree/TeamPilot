# BUILD - Engage steps can say who is sending - {my_name} and {my_manager}

### Sender placeholders
write-path: none new — flows store the placeholder text as typed (steps unchanged).
read-path: listEngage -> profiles (rep: full_name, manager_id) -> profiles (manager: full_name) -> fillTemplate(myName, myManager) -> Today step text.
