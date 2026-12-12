#!/bin/bash
# start-backend.sh로 띄운 Backend 서비스를 종료한다.
pkill -f 'services/.*-service-0.0.1-SNAPSHOT.jar --spring.profiles.active=local' && echo stopped || echo "실행 중인 서비스 없음"
