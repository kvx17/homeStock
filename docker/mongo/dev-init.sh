#!/bin/bash
# Run after mongo is up in dev: docker compose -f docker-compose.dev.yml exec mongo bash /dev-init.sh
mongosh --eval 'try { rs.status() } catch(e) { rs.initiate({_id:"rs0", members:[{_id:0, host:"127.0.0.1:27017"}]}) }'
mongosh --eval '
db = db.getSiblingDB("homestock");
try {
  db.createUser({
    user: "homestock",
    pwd: "homestock",
    roles: [{ role: "readWrite", db: "homestock" }]
  });
} catch (e) { print(e); }
'
