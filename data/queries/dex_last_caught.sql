select c.code, c.name_en, c.name_fr, ic.timestamp
from countrydex._in_countrydex ic
join countrydex._country c on ic.code = c.code
where ic.owner = $1
order by ic.timestamp desc
limit 1;
